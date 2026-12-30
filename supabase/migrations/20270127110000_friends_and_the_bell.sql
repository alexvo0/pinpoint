-- The bell on Home, finding and inviting friends, and how themes show on Home (Alex, 30 Dec 2026, four rounds of designs).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- Behind the bell ---------------------------------------------------------------
-- A request is news for who was asked, a yes for who asked. A no stays quiet, so it is never in here.
alter table public.friendships add column asked_seen_at timestamptz, add column asker_seen_at timestamptz;
comment on column public.friendships.asked_seen_at is 'When who was asked saw the request behind the bell.';
comment on column public.friendships.asker_seen_at is 'When who asked saw the yes behind the bell.';
-- Whoever is friends already isn't told so now.
update public.friendships set asker_seen_at = now(), asked_seen_at = now() where status <> 'asked';

-- The number on the bell. Asked on every page, so only from the two indexes.
create function public.my_news_count() returns int
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.notices where user_id = (select auth.uid()) and seen_at is null)::int
    + (select count(*) from public.friendships where asked = (select auth.uid()) and status = 'asked' and asked_seen_at is null)::int
    + (select count(*) from public.friendships where asker = (select auth.uid()) and status = 'friends' and asker_seen_at is null)::int
$$;

-- Friends two people share. Who keeps their profile closed is never named to others, so doesn't count either.
create function public.friends_in_common(a uuid, b uuid) returns setof uuid
language sql stable security definer set search_path = '' rows 5 as $$
  select p.id from (
    select case when f.asker = a then f.asked else f.asker end as id from public.friendships f where f.status = 'friends' and a in (f.asker, f.asked)
    intersect
    select case when f.asker = b then f.asked else f.asker end from public.friendships f where f.status = 'friends' and b in (f.asker, f.asked)) x
  join public.profiles p on p.id = x.id and p.profile_public
$$;
revoke all on function public.friends_in_common(uuid, uuid) from public, anon, authenticated;

-- What stands behind it: who waits for an answer, and the news of a month. `at` goes back to my_news_seen(), so that what comes in meanwhile stays new.
create function public.my_news() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id)
  select jsonb_build_object('at', now(),
    'asks', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'name', p.display_name, 'avatar', p.avatar_url, 'page', p.profile_public,
        'fresh', f.asked_seen_at is null, 'common', (select count(*) from public.friends_in_common(me.id, p.id))) order by f.created_at desc)
      from me join public.friendships f on f.asked = me.id and f.status = 'asked' join public.profiles p on p.id = f.asker), '[]'::jsonb),
    'news', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select y.j || jsonb_build_object('at', y.at) as j, y.at from (
        select coalesce(f.answered_at, f.created_at) as at, jsonb_build_object('id', 'yes ' || p.username, 'kind', 'yes', 'fresh', f.asker_seen_at is null, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_url) as j
        from me join public.friendships f on f.asker = me.id and f.status = 'friends' join public.profiles p on p.id = f.asked
        where coalesce(f.answered_at, f.created_at) > now() - interval '1 month' or f.asker_seen_at is null
        union all
        select n.created_at, jsonb_build_object('id', n.id::text, 'kind', n.kind, 'fresh', n.seen_at is null, 'n', n.n, 'reason', n.reason, 'thing', n.thing,
          'list', jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug))
        from me join public.notices n on n.user_id = me.id join public.lists l on l.id = n.list_id
        where (n.created_at > now() - interval '1 month' or n.seen_at is null)
          -- As the row rule of lists: one that was closed to them meanwhile has no name here any more.
          and (l.visibility <> 'private' or l.owner_id = me.id or public.i_joined(l.id))) y
      order by y.at desc limit 60) x), '[]'::jsonb))
  from me
$$;

create function public.my_news_seen(p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v_at timestamptz := least(p_at, now());
begin
  update public.notices set seen_at = now() where user_id = me and seen_at is null and created_at <= v_at;
  update public.friendships set asked_seen_at = now() where asked = me and asked_seen_at is null and created_at <= v_at;
  update public.friendships set asker_seen_at = now() where asker = me and status = 'friends' and asker_seen_at is null and coalesce(answered_at, created_at) <= v_at;
end $$;
create index notices_user_all_idx on public.notices (user_id, created_at desc);

-- Finding friends ----------------------------------------------------------------
-- By the start of any word of their name, or of their username. Only with an open profile (Alex, 30 Dec 2026).
create index profiles_name_trgm on public.profiles using gin ((' ' || public.f_unaccent(display_name)) extensions.gin_trgm_ops) where profile_public;
create index profiles_username_start on public.profiles (lower(username) text_pattern_ops);
create function public.my_find_people(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); q text := regexp_replace(public.f_unaccent(trim(left(p_q, 60))), '([\\%_])', '\\\1', 'g');
begin
  if me is null or length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('username', x.username, 'name', x.display_name, 'avatar', x.avatar_url, 'state', public.friend_state(me, x.id),
      'common', x.common) order by x.common desc, lower(x.display_name), x.username)
    from (select p.*, (select count(*) from public.friends_in_common(me, p.id)) as common from (
      select id, username, display_name, avatar_url from public.profiles
      where profile_public and id <> me and ((' ' || public.f_unaccent(display_name)) like '% ' || q || '%' or lower(username) like ltrim(q, '@') || '%')
      order by lower(username) like ltrim(q, '@') || '%' desc, lower(display_name), username limit 20) p) x), '[]'::jsonb);
end $$;

-- "You may know": friends of your friends, only with how many you share, never who.
create function public.my_may_know() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  mine as (
    select p.id from me join public.friendships f on f.status = 'friends' and me.id in (f.asker, f.asked)
    join public.profiles p on p.id = case when f.asker = me.id then f.asked else f.asker end and p.profile_public
  ),
  theirs as (
    select case when f.asker = m.id then f.asked else f.asker end as id, count(*)::int as common
    from mine m join public.friendships f on f.status = 'friends' and m.id in (f.asker, f.asked) group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('username', x.username, 'name', x.display_name, 'avatar', x.avatar_url, 'state', 'none', 'common', x.common) order by x.common desc, x.username), '[]'::jsonb)
  from (select p.username, p.display_name, p.avatar_url, t.common from me, theirs t join public.profiles p on p.id = t.id and p.profile_public
    where t.id <> me.id and not exists (select 1 from public.friendships f where (f.asker = me.id and f.asked = t.id) or (f.asker = t.id and f.asked = me.id))
    order by t.common desc, p.username limit 6) x
$$;

-- On somebody's profile: how many friends you share, and who.
select pg_temp.put_in('public.profile_page(text,text)', $a$    'things', (select count(*) from mine),$a$,
  $a$    'common', case when p_as is null and (select auth.uid()) is not null and who.id <> (select auth.uid()) then (select count(*) from public.friends_in_common((select auth.uid()), who.id)) else 0 end,
    'things', (select count(*) from mine),$a$);
create function public.my_common_friends(p_username text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.display_name, 'avatar', p.avatar_url, 'page', true) order by lower(p.display_name), p.username), '[]'::jsonb)
  from public.profiles w
  cross join lateral public.friends_in_common((select auth.uid()), w.id) c(id)
  join public.profiles p on p.id = c.id
  where w.id = public.person_called(p_username) and w.id <> (select auth.uid()) and (w.profile_public or public.friend_state((select auth.uid()), w.id) = 'friends')
$$;

-- An invitation: a link of its own, apart from the profile. It says who asks, also when their profile is closed, and is a request like any other.
create table public.friend_links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique default replace(gen_random_uuid()::text, '-', '') check (code ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);
comment on table public.friend_links is 'The link of "Invite a friend" (/i/<code>). Only through my_invite(), invited_by() and my_take_invite().';
alter table public.friend_links enable row level security;
revoke all on public.friend_links from anon, authenticated;

create function public.my_invite() returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  insert into public.friend_links (user_id) values (me) on conflict do nothing;
  select code into v from public.friend_links where user_id = me;
  return v;
end $$;

-- `open`: their page may be read too, for their lists.
create function public.invited_by(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('username', p.username, 'name', p.display_name, 'avatar', p.avatar_url, 'mine', p.id is not distinct from (select auth.uid()), 'state', s.state, 'open', p.profile_public or s.state = 'friends')
  from public.friend_links k join public.profiles p on p.id = k.user_id
  cross join lateral (select public.friend_state((select auth.uid()), p.id) as state) s
  where k.code = p_code
$$;

-- The same steps as set_friend(), which only lets you ask somebody with an open profile.
create function public.ask_friend(p_me uuid, p_them uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- They asked first, or you said no before and changed your mind: that is a yes.
  update public.friendships set status = 'friends', answered_at = now(), asked_seen_at = coalesce(asked_seen_at, now()) where asker = p_them and asked = p_me and status <> 'friends';
  if found or public.friend_state(p_me, p_them) <> 'none' then return; end if;
  if (select count(*) from public.friendships where asker = p_me and status <> 'friends') >= 100 then raise exception 'Wait for some answers first'; end if;
  insert into public.friendships (asker, asked) values (p_me, p_them) on conflict do nothing;
end $$;
revoke all on function public.ask_friend(uuid, uuid) from public, anon, authenticated;

create function public.my_take_invite(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); them uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select user_id into them from public.friend_links where code = p_code;
  if them is null or them = me then raise exception 'Nobody by that link'; end if;
  perform public.ask_friend(me, them);
  return public.friend_state(me, them);
end $$;

create or replace function public.set_friend(p_username text, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); them uuid; can_ask boolean;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_action is null or p_action not in ('add', 'decline', 'remove') then raise exception 'Unknown action'; end if;
  select id, profile_public into them, can_ask from public.profiles where lower(username) = lower(p_username);
  if them is null or them = me then raise exception 'Nobody by that name'; end if;
  if p_action = 'add' then
    if not can_ask and not exists (select 1 from public.friendships f where least(f.asker, f.asked) = least(me, them) and greatest(f.asker, f.asked) = greatest(me, them)) then raise exception 'Nobody by that name'; end if;
    perform public.ask_friend(me, them);
  elsif p_action = 'decline' then
    update public.friendships set status = 'declined', answered_at = now() where asker = them and asked = me and status = 'asked';
  else
    delete from public.friendships
      where (asker = me and asked = them and status in ('asked', 'friends')) or (asker = them and asked = me and status = 'friends');
  end if;
  return public.friend_state(me, them);
end $$;

-- Themes on Home ------------------------------------------------------------------
create table public.home_layouts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  themes text check (themes in ('headings', 'folded', 'none')),
  open text[] not null default '{}' check (cardinality(open) <= 50),
  updated_at timestamptz not null default now()
);
comment on table public.home_layouts is 'How themes show on Home: as headings, folded or not. Empty: headings from nine lists. open: the keys of the themes that are unfolded ("" is Other lists).';
alter table public.home_layouts enable row level security;
create policy "own home" on public.home_layouts for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.home_layouts from anon, authenticated;
grant select, insert, update on public.home_layouts to authenticated;
select pg_temp.put_in('public.my_home_themes()', 'select jsonb_build_object(', $a$select jsonb_build_object(
    'layout', (select jsonb_build_object('themes', h.themes, 'open', h.open) from public.home_layouts h where h.user_id = (select auth.uid())),$a$);

-- Who may call what, and where Health counts it.
do $$ declare f text; begin
  foreach f in array array['my_news_count()', 'my_news()', 'my_news_seen(timestamptz)', 'my_find_people(text)', 'my_may_know()', 'my_common_friends(text)', 'my_invite()', 'my_take_invite(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;
revoke all on function public.invited_by(text) from public;
grant execute on function public.invited_by(text) to anon, authenticated;
