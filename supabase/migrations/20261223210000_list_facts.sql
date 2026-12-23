set lock_timeout = '8s';
-- The small facts on the page of a list: how many countries, what lies furthest, the most seats. This only counts and finds;
-- which facts a list shows, and in what words, is decided in src/lib/list-facts.ts. Everything starts from what you
-- ticked, so a list of 40,000 things costs no more than one of 10. Your own logs only, private ones included.
create or replace function public.my_list_facts(p_list_id bigint, p_part bigint default null)
returns jsonb
language sql stable set search_path to ''
as $$
  with done as materialized (
    select r.entity_id
    from public.my_reached_entities() r
    cross join lateral (select 1 from public.list_members m where m.entity_id = r.entity_id and m.list_id = p_list_id and not m.excluded offset 0) lm
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = r.entity_id)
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
    where pp.user_id = (select auth.uid()) and c.lat is not null and c.lng is not null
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
    select t.id, t.ref, t.name, l.rating, l.created_at, case when l.occurred_precision <> 'unknown' then l.occurred_on end as day
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    join thing t on t.id = coalesce(mg.surviving_id, l.entity_id)
    where l.user_id = (select auth.uid()) and l.status = 'logged'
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
revoke execute on function public.my_list_facts(bigint, bigint) from public, anon;
grant execute on function public.my_list_facts(bigint, bigint) to authenticated;
