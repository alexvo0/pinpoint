set local lock_timeout = '8s';
-- Friends (Alex, 23 Dec 2026). You ask someone from their profile; after a yes you see each other's lists and can
-- compare them. Nobody reads the table itself: everything goes through the functions below, so a "no" stays quiet.
create table public.friendships (
  asker uuid not null references public.profiles(id) on delete cascade,
  asked uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'asked' check (status in ('asked', 'friends', 'declined')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  primary key (asker, asked),
  check (asker <> asked)
);
-- One row per pair, whoever asked.
create unique index friendships_pair_idx on public.friendships (least(asker, asked), greatest(asker, asked));
create index friendships_asked_idx on public.friendships (asked, status);
alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;

-- What person a sees of person b: none, asked, asks_you or friends. Someone who got a "no" keeps seeing "asked".
create function public.friend_state(a uuid, b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when f.status = 'friends' then 'friends'
                when f.asker = a then 'asked'
                when f.status = 'asked' then 'asks_you'
                else 'none' end
    from public.friendships f where (f.asker = a and f.asked = b) or (f.asker = b and f.asked = a)), 'none')
$$;
revoke execute on function public.friend_state(uuid, uuid) from public, anon, authenticated;

-- Everything somebody's logs tick, on any list. Others never get to see private logs or drafts.
create function public.ticked_things(p_user uuid, p_own boolean) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select distinct cc.ancestor_id
  from public.logs l
  left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id)
  join public.containment_closure cc on cc.descendant_id = e.id
  where l.user_id = p_user and l.status = 'logged' and (p_own or (l.visibility <> 'private' and e.status <> 'draft'))
$$;
revoke execute on function public.ticked_things(uuid, boolean) from public, anon, authenticated;

-- Ask, answer or stop. Gives the new state back.
create function public.set_friend(p_username text, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); them uuid; can_ask boolean;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_action is null or p_action not in ('add', 'decline', 'remove') then raise exception 'Unknown action'; end if;
  select id, profile_public into them, can_ask from public.profiles where lower(username) = lower(p_username);
  if them is null or them = me then raise exception 'Nobody by that name'; end if;
  if p_action = 'add' then
    -- They asked first, or you said no before and changed your mind: that is a yes.
    update public.friendships set status = 'friends', answered_at = now()
      where asker = them and asked = me and status <> 'friends';
    if not found and public.friend_state(me, them) = 'none' then
      if not can_ask then raise exception 'Nobody by that name'; end if;
      if (select count(*) from public.friendships where asker = me and status <> 'friends') >= 100 then
        raise exception 'Wait for some answers first';
      end if;
      insert into public.friendships (asker, asked) values (me, them) on conflict do nothing;
    end if;
  elsif p_action = 'decline' then
    update public.friendships set status = 'declined', answered_at = now() where asker = them and asked = me and status = 'asked';
  else
    delete from public.friendships
      where (asker = me and asked = them and status in ('asked', 'friends')) or (asker = them and asked = me and status = 'friends');
  end if;
  return public.friend_state(me, them);
end $$;
revoke execute on function public.set_friend(text, text) from public, anon;
grant execute on function public.set_friend(text, text) to authenticated;

-- Your friends, and who is waiting for your answer.
create function public.my_friends() returns jsonb
language sql stable security definer set search_path = '' as $$
  with f as (
    select p.username, p.display_name, p.avatar_url, p.profile_public, f.status, f.created_at, f.asked = (select auth.uid()) as to_me
    from public.friendships f
    join public.profiles p on p.id = case when f.asker = (select auth.uid()) then f.asked else f.asker end
    where (select auth.uid()) in (f.asker, f.asked)
  ), r as (
    select *, jsonb_build_object('username', username, 'name', display_name, 'avatar', avatar_url,
      -- The page of someone who keeps their profile closed opens for friends only.
      'page', profile_public or status = 'friends') as j from f
  )
  select jsonb_build_object(
    'asks', coalesce((select jsonb_agg(j order by created_at desc) from r where status = 'asked' and to_me), '[]'::jsonb),
    'friends', coalesce((select jsonb_agg(j order by lower(display_name), username) from r where status = 'friends'), '[]'::jsonb))
$$;
revoke execute on function public.my_friends() from public, anon;
grant execute on function public.my_friends() to authenticated;

-- The public lists your friends follow, for Explore, without the ones they hide.
create function public.my_friends_lists() returns table (list_id bigint, friends int)
language sql stable security definer set search_path = '' as $$
  select lf.list_id, count(*)::int
  from public.friendships f
  join public.list_follows lf on lf.user_id = case when f.asker = (select auth.uid()) then f.asked else f.asker end
  join public.lists l on l.id = lf.list_id and l.visibility = 'public'
  where f.status = 'friends' and (select auth.uid()) in (f.asker, f.asked)
    and not public.list_progress_hidden(lf.user_id, lf.list_id)
  group by lf.list_id
$$;
revoke execute on function public.my_friends_lists() from public, anon;
grant execute on function public.my_friends_lists() to authenticated;

-- One list, a friend and you. p_tab: them (what they did and you didn't), both, me. Null unless you are friends, they
-- follow the list and they don't hide it. Both counts are over the whole list.
create function public.compare_list(p_username text, p_slug text, p_tab text default 'them', p_limit int default 100, p_offset int default 0)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with who as (
    select p.id, p.username, p.display_name, p.avatar_url from public.profiles p
    where lower(p.username) = lower(p_username) and public.friend_state((select auth.uid()), p.id) = 'friends'
  ),
  li as (
    select l.id, l.name, l.slug, t.key as category from who
    join public.lists l on l.slug = p_slug and l.visibility = 'public'
    join public.list_follows f on f.list_id = l.id and f.user_id = who.id
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    where not public.list_progress_hidden(who.id, l.id)
  ),
  theirs as (
    select t.id from who, public.ticked_things(who.id, false) t(id)
    where not exists (select 1 from public.list_tick_exceptions x, li where x.user_id = who.id and x.list_id = li.id and x.entity_id = t.id)
  ),
  mine as (
    select t.id from li, public.ticked_things((select auth.uid()), true) t(id)
    where not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = li.id and x.entity_id = t.id)
  ),
  members as (
    select lm.entity_id, lm.rank, lm.ordinal, a.id is not null as them, b.id is not null as me
    from li join public.list_members lm on lm.list_id = li.id and not lm.excluded
    left join theirs a on a.id = lm.entity_id
    left join mine b on b.id = lm.entity_id
  ),
  page as (
    select m.entity_id, m.rank, m.ordinal, e.canonical_name, e.slug, e.attributes, t.key as type_key
    from members m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id
    where case p_tab when 'both' then m.them and m.me when 'me' then m.me and not m.them else m.them and not m.me end
    order by m.rank nulls last, m.ordinal nulls last, e.canonical_name, m.entity_id
    limit least(greatest(p_limit, 0), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'list', li.name, 'slug', li.slug, 'category', li.category,
    'username', who.username, 'name', who.display_name, 'avatar', who.avatar_url,
    'total', (select count(*) from members),
    'them', (select count(*) from members where them and not me),
    'both', (select count(*) from members where them and me),
    'me', (select count(*) from members where me and not them),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.entity_id::text, 'name', p.canonical_name, 'slug', p.slug, 'type', p.type_key,
        'street', nullif(p.attributes->>'address', ''),
        'place', coalesce(nullif(p.attributes->>'city', ''), (select tc -> 0 ->> 'name' from public.thing_countries(p.entity_id) tc))
      ) order by p.rank nulls last, p.ordinal nulls last, p.canonical_name, p.entity_id) from page p), '[]'::jsonb))
  from who, li
$$;
revoke execute on function public.compare_list(text, text, text, int, int) from public, anon;
grant execute on function public.compare_list(text, text, text, int, int) to authenticated;

-- Someone's profile: as before, plus the photo, the number of friends and where you two stand. Friends see all lists,
-- also of someone who keeps the page closed to others.
create or replace function public.profile_page(p_username text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with who as (
    select p.id, p.username, p.display_name, p.bio, p.avatar_url, s.state, p.show_lists or s.state = 'friends' as open
    from public.profiles p, lateral (select public.friend_state((select auth.uid()), p.id) as state) s
    where lower(p.username) = lower(p_username) and (p.profile_public or s.state = 'friends')
  ),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from who join public.logs l on l.user_id = who.id and l.status = 'logged' and l.visibility <> 'private'
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    -- A draft is a thing others can't see yet, so it doesn't count for them either.
    join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and e.status <> 'draft'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from mine join public.containment_closure cc on cc.descendant_id = mine.entity_id
  ),
  followed as (
    select l.id, l.name, l.slug, l.icon, l.hue, t.key as category, f.position, f.followed_at, s.pin_position, s.part_id
    from who
    join public.list_follows f on f.user_id = who.id
    join public.lists l on l.id = f.list_id and l.visibility = 'public'
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.open or f.pin_position is not null
    order by f.pin_position nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where r.entity_id is not null and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
    left join reached r on r.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    where sh.part_id is null or exists (
      select 1 from public.list_member_places pc
      where pc.list_id = lm.list_id and pc.place_id = sh.part_id and pc.entity_id = lm.entity_id)
    group by sh.id
  )
  select jsonb_build_object(
    'username', who.username, 'name', who.display_name, 'bio', who.bio, 'avatar', who.avatar_url, 'open', who.open, 'state', who.state,
    'friends', (select count(*) from public.friendships f where f.status = 'friends' and who.id in (f.asker, f.asked)),
    'things', (select count(*) from mine), 'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'icon', sh.icon, 'hue', sh.hue, 'pin', sh.pin_position,
        'part', pe.canonical_name, 'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id left join public.entities pe on pe.id = sh.part_id), '[]'::jsonb))
  from who
$$;
