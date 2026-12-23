set lock_timeout = '8s';
-- Facts of a list can be pinned on your profile, in the same row as pinned lists: at most eight together.
create table public.list_fact_pins (
  user_id uuid not null references auth.users(id) on delete cascade,
  list_id bigint not null references public.lists(id) on delete cascade,
  fact text not null,
  pinned_at timestamptz not null default now(),
  primary key (user_id, list_id, fact)
);
comment on table public.list_fact_pins is 'Facts about a list somebody shows on their profile. Keys as in src/lib/list-facts.ts. Others get them through profile_facts() only.';
create index list_fact_pins_list_idx on public.list_fact_pins (list_id);
alter table public.list_fact_pins enable row level security;
create policy "own fact pins" on public.list_fact_pins for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.list_fact_pins from anon, authenticated;
grant select on public.list_fact_pins to authenticated;

-- The facts of one person on one list, for my_list_facts() and profile_facts(). p_others: only what others may see.
-- p_home: measure from the home city. Never on a profile, because the distance and the place would give that city away.
create or replace function public.facts_of(p_user uuid, p_list_id bigint, p_part bigint, p_others boolean, p_home boolean)
returns jsonb
language sql stable security definer set search_path to ''
as $$
  with own as materialized (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id, l.id, l.rating, l.created_at,
           case when l.occurred_precision <> 'unknown' then l.occurred_on end as day
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    -- What others don't see doesn't count for them either: private logs, and things that are still a draft.
    join public.entities e on e.id = coalesce(mg.surviving_id, l.entity_id) and (not p_others or nullif(e.status, 'draft') is not null)
    where l.user_id = p_user and l.status = 'logged' and (not p_others or nullif(l.visibility, 'private') is not null)
  ),
  reached as materialized (
    select distinct cc.ancestor_id as entity_id
    from (select distinct entity_id from own) o join public.containment_closure cc on cc.descendant_id = o.entity_id
  ),
  done as materialized (
    select r.entity_id
    from reached r
    cross join lateral (select 1 from public.list_members m where m.entity_id = r.entity_id and m.list_id = p_list_id and not m.excluded offset 0) lm
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = p_user and x.list_id = p_list_id and x.entity_id = r.entity_id)
      and (p_part is null or exists (select 1 from public.list_member_places pc
                                     where pc.entity_id = r.entity_id and pc.list_id = p_list_id and pc.place_id = p_part))
  ),
  thing as materialized (
    select e.id, e.lat, e.lng, e.year_num, e.attributes, e.canonical_name as name,
           jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'slug', e.slug, 'type', t.key, 'street', e.attributes ->> 'address', 'city', e.attributes ->> 'city') as ref
    from done d join public.entities e on e.id = d.entity_id join public.entity_types t on t.id = e.entity_type_id
  ),
  place as materialized (
    select d.entity_id, p.id, p.canonical_name as name, case t.key when 'territory' then 'country' else t.key end as kind
    from done d
    cross join lateral (select lp.place_id from public.list_member_places lp where lp.entity_id = d.entity_id and lp.list_id = p_list_id offset 0) x
    join public.entities p on p.id = x.place_id
    join public.entity_types t on t.id = p.entity_type_id
    where t.key in ('continent', 'country', 'territory', 'city')
  ),
  per_place as (select kind, id, name, count(distinct entity_id)::int as n from place group by kind, id, name),
  places as (
    select jsonb_object_agg(kind, jsonb_build_object('n', n, 'top', top, 'most', most)) as j
    from (select kind, count(*)::int as n, (array_agg(name order by per_place.n desc, name))[1] as top, max(per_place.n) as most
          from per_place group by kind) g
  ),
  -- Points on a ball, so that the furthest two are the two with the smallest product. Past 400 things one per degree is
  -- enough, which keeps comparing all of them with each other quick.
  spot as materialized (
    select distinct on (case when (select count(*) from done) > 400 then round(lat)::text || ' ' || round(lng)::text else id::text end)
           ref, name, cos(radians(lat)) * cos(radians(lng)) as x, cos(radians(lat)) * sin(radians(lng)) as y, sin(radians(lat)) as z
    from thing where lat is not null and lng is not null
  ),
  -- Only the city somebody filled in themselves. Nobody is asked for it here.
  home as materialized (
    select cos(radians(c.lat)) * cos(radians(c.lng)) as x, cos(radians(c.lat)) * sin(radians(c.lng)) as y, sin(radians(c.lat)) as z
    from public.profile_places pp join public.entities c on c.id = pp.city_id
    where p_home and pp.user_id = p_user and c.lat is not null and c.lng is not null
  ),
  far as (
    select jsonb_build_object('km', 6371 * acos(greatest(-1, least(1, dot))), 'a', a, 'b', b) as j
    from ((select s.x * h.x + s.y * h.y + s.z * h.z as dot, s.ref as a, null::jsonb as b
           from spot s, home h order by 1, s.name limit 1)
          union all
          (select a.x * b.x + a.y * b.y + a.z * b.z, a.ref, b.ref
           from spot a join spot b on a.ref ->> 'id' < b.ref ->> 'id'
           where not exists (select 1 from home) order by 1, a.name, b.name limit 1)) f
  ),
  num as (
    select k.key, (t.attributes ->> k.key)::numeric as v, t.ref, t.name
    from thing t
    cross join (values ('capacity'), ('height_m'), ('length_km'), ('pieces'), ('first_year'), ('year'), ('dateInscribed')) k(key)
    where t.attributes ->> k.key ~ '^\d{1,9}(\.\d+)?$'
  ),
  nums as (
    select jsonb_object_agg(key, j) as j
    from (select key, jsonb_build_object('n', count(*), 'sum', sum(v), 'max', max(v), 'max_ref', (array_agg(ref order by v desc, name))[1],
                                         'min', min(v), 'min_ref', (array_agg(ref order by v, name))[1]) as j
          from num group by key) g
  ),
  grouped as (
    select k.key, t.attributes ->> k.key as name, count(*)::int as n
    from thing t cross join (values ('make'), ('author')) k(key)
    where nullif(t.attributes ->> k.key, '') is not null group by 1, 2
  ),
  groups as (
    select jsonb_object_agg(key, jsonb_build_object('n', n, 'top', top, 'most', most)) as j
    from (select key, count(*)::int as n, (array_agg(name order by grouped.n desc, name))[1] as top, max(grouped.n) as most
          from grouped group by key) g
  ),
  decade as (
    select jsonb_build_object('from', year_num / 10 * 10, 'most', count(*)) as j
    from thing where year_num is not null group by year_num / 10 order by count(*) desc, year_num / 10 desc limit 1
  ),
  mine as materialized (
    select t.id, t.ref, t.name, o.rating, o.created_at, o.day from own o join thing t on t.id = o.entity_id
  )
  select jsonb_build_object(
    'done', (select count(*)::int from done),
    'places', coalesce((select j from places), '{}'),
    'far', (select j from far),
    'nums', coalesce((select j from nums), '{}'),
    'groups', coalesce((select j from groups), '{}'),
    'decade', (select j from decade),
    'first', (select jsonb_build_object('year', extract(year from day)::int, 'ref', ref) from mine where day is not null order by day, created_at limit 1),
    'dated', (select count(distinct id)::int from mine where day is not null),
    'best_year', (select jsonb_build_object('year', extract(year from day)::int, 'n', count(distinct id)) from mine
                  where day is not null group by extract(year from day) order by count(distinct id) desc, extract(year from day) desc limit 1),
    'visits', (select jsonb_build_object('n', count(*), 'ref', ref) from mine group by id, ref, name having count(*) > 1 order by count(*) desc, name limit 1),
    'rated', (select jsonb_build_object('rating', rating, 'n', count(*) over (), 'ref', ref)
              from (select distinct on (id) id, ref, rating, created_at from mine where rating is not null order by id, rating desc) b
              where rating = (select max(rating) from mine) order by created_at desc limit 1))
$$;
revoke execute on function public.facts_of(uuid, bigint, bigint, boolean, boolean) from public, anon, authenticated;

-- The same answer as before. The check is the row rule on lists, which a definer function doesn't get by itself.
create or replace function public.my_list_facts(p_list_id bigint, p_part bigint default null)
returns jsonb
language sql stable security definer set search_path to ''
as $$
  select public.facts_of((select auth.uid()), l.id, p_part, false, true)
  from public.lists l
  where l.id = p_list_id and (select auth.uid()) is not null
    and (l.visibility <> 'private' or l.owner_id = (select auth.uid()) or (l.left_at is not null and public.i_follow(l.id))
         or (l.owner_id is not null and l.taken_down_at is null and public.i_joined(l.id)))
$$;
revoke execute on function public.my_list_facts(bigint, bigint) from public, anon;
grant execute on function public.my_list_facts(bigint, bigint) to authenticated;

-- The pins that show: on a list you follow and don't hide.
create or replace function public.live_fact_pins(p_user uuid) returns setof public.list_fact_pins
language sql stable security definer set search_path to '' as $$
  select f.* from public.list_fact_pins f
  join public.list_follows w on w.user_id = f.user_id and w.list_id = f.list_id
  where f.user_id = p_user and not public.list_progress_hidden(p_user, f.list_id)
$$;
revoke execute on function public.live_fact_pins(uuid) from public, anon, authenticated;

create or replace function public.set_fact_pin(p_list_id bigint, p_fact text, p_on boolean) returns text
language plpgsql security definer set search_path to '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not p_on then
    delete from public.list_fact_pins where user_id = me and list_id = p_list_id and fact = p_fact;
    return 'ok';
  end if;
  if p_fact is null or p_fact <> all (array['countries', 'cities', 'continents', 'city', 'far', 'capacity', 'height', 'ridden', 'longest', 'pieces', 'biggest',
       'oldest_set', 'first_year', 'inscribed', 'makes', 'make', 'author', 'decade', 'rated', 'visits', 'first', 'best_year']) then
    raise exception 'No such fact';
  end if;
  if not exists (select 1 from public.list_follows w where w.user_id = me and w.list_id = p_list_id) or public.list_progress_hidden(me, p_list_id) then
    return 'hidden';
  end if;
  if (select count(*) from public.live_fact_pins(me) f where (f.list_id, f.fact) <> (p_list_id, p_fact))
     + (select count(*) from public.user_list_settings s where s.user_id = me and s.pin_position is not null) >= 8 then
    return 'full';
  end if;
  insert into public.list_fact_pins (user_id, list_id, fact) values (me, p_list_id, p_fact) on conflict do nothing;
  return 'ok';
end $$;
revoke execute on function public.set_fact_pin(bigint, text, boolean) from public, anon;
grant execute on function public.set_fact_pin(bigint, text, boolean) to authenticated;

-- What a profile shows: per pin its list and only the numbers of that one fact. Your own page counts your private logs,
-- everybody else's view doesn't; p_as_others shows you your page the way they see it.
create or replace function public.profile_facts(p_username text, p_as_others boolean default false) returns jsonb
language sql stable security definer set search_path to '' as $$
  with who as (
    select p.id, p.id is not distinct from (select auth.uid()) and not p_as_others as mine
    from public.profiles p
    where lower(p.username) = lower(p_username)
      and (p.profile_public or p.id = (select auth.uid()) or public.friend_state((select auth.uid()), p.id) = 'friends')
  ),
  pin as materialized (
    select f.list_id, f.fact, f.pinned_at, l.name, l.slug, l.icon, l.hue, t.key as category, who.id as user_id, who.mine
    from who cross join lateral public.live_fact_pins(who.id) f
    join public.lists l on l.id = f.list_id and (l.visibility = 'public' or who.mine)
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    order by f.pinned_at limit 8
  ),
  raw as materialized (
    select x.list_id, public.facts_of(x.user_id, x.list_id, null, not x.mine, false) as j
    from (select distinct list_id, user_id, mine from pin) x
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.list_id::text, 'name', p.name, 'slug', p.slug, 'category', p.category, 'icon', p.icon, 'hue', p.hue, 'fact', p.fact,
    'raw', jsonb_build_object('done', r.j -> 'done', 'places', '{}'::jsonb, 'nums', '{}'::jsonb, 'groups', '{}'::jsonb) || case
      when p.fact in ('countries', 'cities', 'continents') then jsonb_build_object('places',
        (select coalesce(jsonb_object_agg(k, jsonb_build_object('n', v -> 'n')), '{}') from jsonb_each(r.j -> 'places') e(k, v)
         where k = case p.fact when 'countries' then 'country' when 'cities' then 'city' else 'continent' end))
      when p.fact = 'city' then jsonb_build_object('places', jsonb_strip_nulls(jsonb_build_object('city', r.j -> 'places' -> 'city')))
      when p.fact in ('makes', 'make', 'author') then jsonb_build_object('groups',
        jsonb_strip_nulls(jsonb_build_object(case p.fact when 'author' then 'author' else 'make' end, r.j -> 'groups' -> case p.fact when 'author' then 'author' else 'make' end)))
      when p.fact in ('far', 'decade', 'rated', 'visits') then jsonb_build_object(p.fact, r.j -> p.fact)
      when p.fact in ('first', 'best_year') then jsonb_build_object(p.fact, r.j -> p.fact, 'dated', r.j -> 'dated')
      else jsonb_build_object('nums', (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(r.j -> 'nums') e(k, v)
        where k = any (case p.fact when 'capacity' then array['capacity'] when 'height' then array['height_m'] when 'first_year' then array['first_year']
          when 'inscribed' then array['dateInscribed'] when 'oldest_set' then array['pieces', 'year']
          when 'pieces' then array['pieces'] when 'biggest' then array['pieces'] else array['length_km'] end)))
      end) order by p.pinned_at, p.fact), '[]'::jsonb)
  from pin p join raw r on r.list_id = p.list_id
$$;
revoke execute on function public.profile_facts(text, boolean) from public;
grant execute on function public.profile_facts(text, boolean) to anon, authenticated;

-- Eight in all: lists and facts share the row.
do $$
declare d text; o text;
begin
  d := pg_get_functiondef('public.set_my_pins(bigint[])'::regprocedure);
  o := 'coalesce(cardinality(p_list_ids), 0) > 8';
  if strpos(d, o) = 0 then raise exception 'set_my_pins has changed'; end if;
  execute replace(d, o, 'coalesce(cardinality(p_list_ids), 0) + (select count(*) from public.list_fact_pins f
      where f.user_id = me and exists (select 1 from public.list_follows w where w.user_id = me and w.list_id = f.list_id)
        and not public.list_progress_hidden(me, f.list_id)) > 8');
  -- Somebody who keeps a copy of a list its maker took back keeps the pins on it.
  d := pg_get_functiondef('public.leave_behind(public.lists)'::regprocedure);
  o := 'update public.list_part_choices set list_id = v_new';
  if strpos(d, o) = 0 then raise exception 'leave_behind has changed'; end if;
  execute replace(d, o, 'update public.list_fact_pins set list_id = v_new where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  ' || o);
end $$;
