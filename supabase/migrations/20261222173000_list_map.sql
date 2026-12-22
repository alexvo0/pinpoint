-- The explorable map of a list. Two reads, both from the person's own point of view:
-- my_list_map: what to draw in one view of the map. A list up to p_whole places comes whole, once ('whole': true);
--   a longer one comes per view, as single places when there are few and else as groups on a grid.
-- my_list_things: name, place and tick of the things someone clicked.
create index if not exists entities_lng_lat_idx on public.entities (lng, lat) where lat is not null and lng is not null;

create or replace function public.my_list_map(
  p_list_id bigint, p_part bigint default null,
  p_west float8 default -180, p_south float8 default -90, p_east float8 default 180, p_north float8 default 90,
  p_cell float8 default 10, p_whole int default 4000, p_single int default 600)
returns jsonb
language sql stable set search_path to ''
as $$
  with size as (
    select case when p_part is null
      then (select count(*) from (select 1 from public.list_members m where m.list_id = p_list_id and not m.excluded limit p_whole + 1) a)
      else (select count(*) from (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part limit p_whole + 1) b)
    end <= p_whole as whole
  ),
  r as (select entity_id from public.my_reached_entities()),
  pts as materialized (
    select e.id, e.lng, e.lat, case when t.key = 'country' then e.natural_key end as iso,
           -- Web Mercator on a 1000 x 1000 square, as in src/lib/geo.ts.
           (e.lng + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, e.lat))) / 2)) / pi()) / 2 * 1000 as y,
           r.entity_id is not null and not exists (
             select 1 from public.list_tick_exceptions x
             where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id) as done
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join r on r.entity_id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded and e.lat is not null and e.lng is not null
      and ((select whole from size) or (e.lng between p_west and p_east and e.lat between p_south and p_north))
      and (p_part is null or exists (
        select 1 from public.list_member_places pc
        where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  grid as (
    select not (select whole from size) and (select count(*) from pts) > p_single as on_grid, greatest(p_cell, 0.0001) as cell
  )
  -- One point: [lng, lat, how many done, how many, id when it is one thing, ISO code when it is a country].
  select jsonb_build_object('whole', (select whole from size), 'points', coalesce(jsonb_agg(g.p), '[]'::jsonb))
  from (
    select jsonb_build_array(round(avg(lng)::numeric, 5), round(avg(lat)::numeric, 5), count(*) filter (where done), count(*),
                             case when count(*) = 1 then min(id)::text end, min(iso)) as p
    from pts, grid
    group by case when on_grid then floor(x / cell) else id end, case when on_grid then floor(y / cell) end
  ) g
$$;
revoke execute on function public.my_list_map(bigint, bigint, float8, float8, float8, float8, float8, int, int) from public;
grant execute on function public.my_list_map(bigint, bigint, float8, float8, float8, float8, float8, int, int) to anon, authenticated;

create or replace function public.my_list_things(p_list_id bigint, p_ids bigint[])
returns jsonb
language sql stable set search_path to ''
as $$
  with mine as (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id, max(l.rating) as rating, max(l.created_at) as last_at
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.status = 'logged'
    group by 1
  ),
  -- Everything of yours that ticks one of these things: the log itself, or one inside it.
  hit as (
    select cc.ancestor_id as entity_id, m.entity_id as inner_id, max(m.last_at) as last_at
    from mine m
    join public.containment_closure cc on cc.descendant_id = m.entity_id and cc.ancestor_id = any(p_ids)
    group by 1, 2
  ),
  things as (
    select e.id, e.canonical_name, e.slug, t.key, e.sort_key,
           nullif(substring(coalesce(e.attributes->>'year', e.attributes->>'dateInscribed') from '^\d{4}'), '')::int as year,
           mine.entity_id is not null as logged, mine.rating,
           exists (select 1 from hit where hit.entity_id = e.id) and not exists (
             select 1 from public.list_tick_exceptions x
             where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = e.id) as done
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join mine on mine.entity_id = e.id
    where lm.list_id = p_list_id and not lm.excluded and lm.entity_id = any(p_ids)
    order by e.sort_key, e.id limit 20
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', th.id::text, 'name', th.canonical_name, 'slug', th.slug, 'type', th.key, 'year', th.year,
    'done', th.done, 'logged', th.logged, 'rating', th.rating,
    'place', (select string_agg(p.name, ', ' order by p.city desc) from (
        select distinct on (ct.key) c.canonical_name as name, ct.key = 'city' as city
        from public.containment_closure cc
        join public.entities c on c.id = cc.ancestor_id
        join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('city', 'country')
        where cc.descendant_id = th.id and cc.kind = 'geographic' and cc.depth > 0
        order by ct.key, cc.depth, c.id) p),
    'via', case when th.done and not th.logged then (
        select jsonb_build_object('name', (array_agg(i.canonical_name order by h.last_at desc, i.id))[1], 'n', count(*))
        from hit h join public.entities i on i.id = h.inner_id where h.entity_id = th.id) end
  ) order by th.sort_key, th.id), '[]'::jsonb)
  from things th
$$;
revoke execute on function public.my_list_things(bigint, bigint[]) from public;
grant execute on function public.my_list_things(bigint, bigint[]) to anon, authenticated;
