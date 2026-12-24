-- How somebody arranged their profile. No row, or something that is not in it: the usual order, after what is.
--   parts: what shows on your own page, in this order; null = everything.
--   lists: the order of your lists there. Home has its own (list_follows.position).
--   pins: '12' is a list, '12:countries' a fact about it; null = finished lists first, then the others, then facts.
create table public.profile_layouts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  parts text[] check (parts <@ array['lists', 'later', 'diary'] and cardinality(parts) <= 3),
  lists bigint[] check (cardinality(lists) <= 1000),
  pins text[] check (cardinality(pins) <= 16),
  updated_at timestamptz not null default now()
);
comment on table public.profile_layouts is 'How somebody arranged their profile. Only their own; others see the outcome through profile_page().';
alter table public.profile_layouts enable row level security;
create policy "own layout" on public.profile_layouts to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.profile_layouts from public, anon, authenticated;
grant select, insert, update on public.profile_layouts to authenticated;

-- As before, with the order of the lists and of the pins.
CREATE OR REPLACE FUNCTION public.profile_page(p_username text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select l.id, l.name, l.slug, l.icon, l.hue, t.key as category, array_position(pl.lists, l.id) as place, f.position, f.followed_at, s.pin_position, f.whole,
      case when not f.whole then array(select c.part_id from public.list_part_choices c where c.user_id = who.id and c.list_id = l.id and c.shown) end as parts
    from who
    join public.list_follows f on f.user_id = who.id
    left join public.profile_layouts pl on pl.user_id = who.id
    join public.lists l on l.id = f.list_id and l.visibility = 'public'
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.open or f.pin_position is not null
    order by f.pin_position nulls last, f.place nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where r.entity_id is not null and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
      and (sh.whole or exists (select 1 from public.list_member_places mp
                               where mp.list_id = sh.id and mp.entity_id = lm.entity_id and mp.place_id = any (sh.parts)))
    left join reached r on r.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    group by sh.id
  )
  select jsonb_build_object(
    'username', who.username, 'name', who.display_name, 'bio', who.bio, 'avatar', who.avatar_url, 'open', who.open, 'state', who.state,
    'place', (
      select jsonb_build_object('city', city.canonical_name, 'country', land.canonical_name, 'code', land.natural_key)
      from public.profile_places x
      left join public.entities city on city.id = x.city_id
      left join public.entities land on land.id = x.country_id
      where x.user_id = who.id and (x.city_id is not null or x.country_id is not null)
        and (x.audience = 'public' or (x.audience = 'friends' and who.state = 'friends'))),
    'friends', (select count(*) from public.friendships f where f.status = 'friends' and who.id in (f.asker, f.asked)),
    'things', (select count(*) from mine),
    -- Only pins on lists that show, so a hidden or private list never gives itself away.
    'pin_order', coalesce((select jsonb_agg(k.pin order by k.nr) from public.profile_layouts pl, unnest(pl.pins) with ordinality k(pin, nr)
      where pl.user_id = who.id and exists (select 1 from followed f where f.id::text = split_part(k.pin, ':', 1))), '[]'::jsonb),
    'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'icon', sh.icon, 'hue', sh.hue, 'pin', sh.pin_position, 'parts', (select jsonb_agg(e.canonical_name order by e.canonical_name) from public.entities e where e.id = any (sh.parts)),
        'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.place nulls last, sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id), '[]'::jsonb))
  from who
$function$;

-- Somebody who keeps a copy of a list its maker took back keeps its place on the profile.
do $$
declare d text; o text;
begin
  d := pg_get_functiondef('public.leave_behind(public.lists)'::regprocedure);
  o := 'update public.list_follows set list_id = v_new';
  if strpos(d, o) = 0 then raise exception 'leave_behind has changed'; end if;
  execute replace(d, o, 'update public.profile_layouts x set lists = array_replace(x.lists, l.id, v_new),
      pins = (select array_agg(regexp_replace(k.pin, ''^'' || l.id || ''(:|$)'', v_new || ''\1'') order by k.nr) from unnest(x.pins) with ordinality k(pin, nr))
    where x.user_id <> l.owner_id and x.user_id in (select f.user_id from public.list_follows f where f.list_id = l.id)
      and x.user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  ' || o);
end $$;
