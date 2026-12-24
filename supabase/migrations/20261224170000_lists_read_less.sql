-- A list reads only what it shows. To put a list in order or on a map, the database looked up every thing on it, one by one,
-- in a table of 85,000 (soon millions): 166,000 page reads for one view of McDonald's, 28,000 for museums. What ordering and
-- maps need (name to sort on, year, spot) now stands beside the thing on the list itself, in one index that is read in order.
set local lock_timeout = '3s';

-- 1. The copies. The thing itself stays the source: triggers fill and follow it, nobody writes these by hand.
alter table public.list_members add column sort_key text collate "C", add column year_num int, add column lat float8, add column lng float8;
comment on column public.list_members.sort_key is 'Copy of entities.sort_key, kept by a trigger, as are year_num, lat and lng: for order and maps without reading the things.';

-- Copying is not a change of the list: without this an approved list would go back to waiting.
drop trigger list_members_updated on public.list_members;
create trigger list_members_updated after update on public.list_members referencing new table as changed for each statement
  when (coalesce(current_setting('pinpoint.copying', true), '') <> 'on') execute function public.list_members_changed();
drop trigger list_sizes_updated on public.list_members;
create trigger list_sizes_updated after update on public.list_members referencing new table as changed for each statement
  when (coalesce(current_setting('pinpoint.copying', true), '') <> 'on') execute function public.list_size_changed();

create function public.copy_to_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select e.sort_key, e.year_num, e.lat, e.lng into new.sort_key, new.year_num, new.lat, new.lng from public.entities e where e.id = new.entity_id;
  return new;
end $$;
create trigger list_members_copy before insert or update of entity_id on public.list_members for each row execute function public.copy_to_member();

create function public.copy_to_members() returns trigger language plpgsql security definer set search_path = '' as $$
declare was text := coalesce(current_setting('pinpoint.copying', true), '');
begin
  perform set_config('pinpoint.copying', 'on', true);
  update public.list_members m set sort_key = n.sort_key, year_num = n.year_num, lat = n.lat, lng = n.lng
    from new_rows n
    where m.entity_id = n.id and (m.sort_key, m.year_num, m.lat, m.lng) is distinct from (n.sort_key, n.year_num, n.lat, n.lng);
  perform set_config('pinpoint.copying', was, true);
  return null;
end $$;
create trigger entities_copy_to_members after update on public.entities referencing new table as new_rows
  for each statement execute function public.copy_to_members();
revoke all on function public.copy_to_member(), public.copy_to_members() from public, anon, authenticated;

select set_config('pinpoint.copying', 'on', true);
update public.list_members m set sort_key = e.sort_key, year_num = e.year_num, lat = e.lat, lng = e.lng from public.entities e where e.id = m.entity_id;
select set_config('pinpoint.copying', '', true);

-- 2. The indexes. One for a list in order, with all a page and a map need; one for the largest places of a list.
create index list_members_in_order on public.list_members (list_id, sort_key, entity_id) include (rank, year_num, lat, lng) where not excluded;
create index list_place_counts_largest on public.list_place_counts (list_id, members desc, place_id);
-- The parts of a World Heritage site: a country has thousands of things in it, and finding out that none is a part read them all.
create index containment_closure_parts on public.containment_closure (ancestor_id, descendant_id) where kind = 'component' and depth > 0;
-- These do nothing any more that another one doesn't do as well. Every index is written with every load and takes memory.
drop index public.list_members_list_entity;
drop index public.entities_list_cols;
drop index public.entities_type_idx;
analyze public.list_members;

-- 3. The functions. The same answers.
CREATE OR REPLACE FUNCTION public.my_list_page(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_filter text DEFAULT 'all'::text, p_sort text DEFAULT 'az'::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 16, p_offset integer DEFAULT 0, p_fact text DEFAULT NULL::text, p_only bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with r as (select entity_id from public.my_reached_entities()),
  mine as (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id,
           bool_or(l.status = 'logged') as logged, bool_or(l.status = 'wishlisted') as wished,
           max(l.rating) filter (where l.status = 'logged') as rating,
           max(l.created_at) filter (where l.status = 'logged') as last_at,
           max(l.occurred_on) filter (where l.status = 'logged') as last_on,
           (max(extract(year from l.occurred_on)) filter (where l.status = 'logged'))::int as logged_year
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid())
    group by 1
  ),
  off as (
    select x.entity_id from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id
  ),
  qs as (select nullif(public.f_unaccent(trim(coalesce(p_q, ''))), '') as q),
  -- Things on the list found through a place name ("Italy", a city): only when searching.
  qplace as (
    select distinct pc.entity_id from qs, public.list_member_places pc
    join public.entities pe on pe.id = pc.place_id
    where qs.q is not null and pc.list_id = p_list_id and pe.name_key ~>=~ qs.q and pe.name_key ~<~ (qs.q || chr(1114111))
  ),
  -- The countries you have been to first, so their type is looked up once and not for everything in them.
  been as materialized (
    select r.entity_id from r join public.entities pe on pe.id = r.entity_id
    join public.entity_types pt on pt.id = pe.entity_type_id and pt.key in ('country', 'territory')
    where p_sort = 'logged'
  ),
  near as (
    select distinct pc.entity_id from been
    cross join lateral (select x.entity_id from public.list_member_places x where x.list_id = p_list_id and x.place_id = been.entity_id offset 0) pc
    where p_only is null
    union
    select o.id from unnest(p_only) o(id)
    where exists (
      select 1 from (select x.place_id from public.list_member_places x where x.entity_id = o.id and x.list_id = p_list_id offset 0) pc
      where pc.place_id in (select entity_id from been))
  ),
  base as (
    select lm.entity_id, lm.rank, lm.sort_key as sort_name, lm.year_num as year,
           r.entity_id is not null and off.entity_id is null as done, lm.entity_id in (select entity_id from near) as near, coalesce(mine.logged, false) as logged,
           coalesce(mine.wished, false) as wished, mine.rating, mine.last_at, mine.logged_year
    from (
      select a.entity_id, a.rank, a.sort_key, a.year_num from public.list_members a where p_only is null and a.list_id = p_list_id and not a.excluded
      union all
      select a.entity_id, a.rank, a.sort_key, a.year_num from unnest(p_only) o(id)
        cross join lateral (select x.* from public.list_members x where x.list_id = p_list_id and x.entity_id = o.id and not x.excluded offset 0) a
    ) lm
    left join r on r.entity_id = lm.entity_id
    left join mine on mine.entity_id = lm.entity_id
    left join off on off.entity_id = lm.entity_id
    where (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  stats as (
    select count(*)::int as total, count(*) filter (where done)::int as done,
           count(*) filter (where done and not logged)::int as through,
           bool_or(rank is not null) as ranked, count(year) > count(*) / 2 as years, bool_or(rating is not null) as rated
    from base
  ),
  hit as (
    select b.* from base b, qs
    where case when qs.q is not null then
                 exists (select 1 from public.entities e2 where e2.id = b.entity_id and e2.name_key like '%' || qs.q || '%')
                 or b.entity_id in (select entity_id from qplace)
               when p_filter = 'logged' then done
               when p_filter = 'through' then done and not logged
               when p_filter = 'notyet' then not done
               when p_filter = 'later' then wished and not done
               else true end
  ),
  page as (
    select * from hit
    order by
      case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
      case when p_sort = 'newest' then year end desc nulls last,
      case when p_sort = 'oldest' then year end asc nulls last,
      case when p_sort = 'stars' then rating end desc nulls last, case when p_sort = 'stars' then case when logged then 0 when done then 1 else 2 end end,
      case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
      case when p_sort = 'logged' then near end desc,
      sort_name, entity_id
    limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  ),
  shown as (
    select p.*, e.canonical_name as name, e.slug, t.key as type_key,
           e.attributes->>'address' as street, nullif(e.attributes->>'city', '') as city_attr,
           e.attributes->>'closed' as closed, e.attributes->>'reopens' as reopens
    from page p join public.entities e on e.id = p.entity_id join public.entity_types t on t.id = e.entity_type_id
  ),
  -- Why a row is ticked without a log of its own: your most telling log inside it (reason_rank()), and how many things there are.
  -- Only for the rows of this page, and only from your own logs.
  via as (
    select p.entity_id, count(distinct i.id)::int as n, (array_agg(i.canonical_name order by public.reason_rank(it.key), cc.depth, m.last_on desc nulls last, m.last_at desc, i.id))[1] as name
    from mine m
    -- From your logs up, not from a country down to everything in it.
    cross join lateral (select x.ancestor_id, x.descendant_id, x.depth from public.containment_closure x where x.descendant_id = m.entity_id offset 0) cc
    join page p on p.entity_id = cc.ancestor_id and cc.descendant_id <> p.entity_id
    join public.entities i on i.id = m.entity_id
    join public.entity_types it on it.id = i.entity_type_id
    where m.logged and p.done and not p.logged
    group by p.entity_id
  )
  select jsonb_build_object(
    'total', s.total, 'done', s.done, 'through', s.through, 'ranked', s.ranked, 'years', s.years, 'rated', s.rated,
    'matched', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', entity_id::text, 'name', name, 'slug', slug, 'rank', rank, 'type', type_key, 'done', done, 'logged', logged,
        'wished', wished, 'rating', rating, 'year', year, 'logged_year', logged_year,
        'closed', closed, 'reopens', reopens, 'street', street, 'place', coalesce(
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
           where cc.descendant_id = shown.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          city_attr,
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
           where cc.descendant_id = shown.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          (select case jsonb_array_length(tc) when 0 then null when 1 then tc -> 0 ->> 'name' else jsonb_array_length(tc) || ' countries' end
           from public.thing_countries(shown.entity_id) tc)),
        'note', (select nt.note from public.list_members nt where nt.list_id = p_list_id and nt.entity_id = shown.entity_id), 'via', (select jsonb_build_object('name', via.name, 'n', via.n) from via where via.entity_id = shown.entity_id),
        'country', coalesce((select min(c.natural_key) from public.containment_closure cc
                      join public.entities c on c.id = cc.ancestor_id
                      join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
                    where cc.descendant_id = shown.entity_id and cc.kind = 'geographic'),
          (select case when jsonb_array_length(tc) = 1 then tc -> 0 ->> 'code' end from public.thing_countries(shown.entity_id) tc)))
      order by
        case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
        case when p_sort = 'newest' then year end desc nulls last,
        case when p_sort = 'oldest' then year end asc nulls last,
        case when p_sort = 'stars' then rating end desc nulls last, case when p_sort = 'stars' then case when logged then 0 when done then 1 else 2 end end,
        case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
        case when p_sort = 'logged' then near end desc,
        sort_name, entity_id) from shown), '[]'::jsonb))
  from stats s
$function$
;

CREATE OR REPLACE FUNCTION public.my_list_points(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_max integer DEFAULT 4000, p_fact text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with r as (select entity_id from public.my_reached_entities()),
  pts as (
    select (lm.lng::double precision + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, lm.lat::double precision))) / 2)) / pi()) / 2 * 1000 as y,
           lm.entity_id in (select entity_id from r) and not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id) as done
    from public.list_members lm
    where lm.list_id = p_list_id and not lm.excluded and lm.lat is not null and lm.lng is not null
      and (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  n as (select count(*) as c from pts),
  cell as (select case when (select c from n) <= p_max then 0 else greatest(1.0, sqrt((select c from n)::float / p_max) * 4) end as s)
  select jsonb_build_object('count', (select c from n), 'grouped', (select s from cell) > 0, 'points', coalesce(jsonb_agg(p), '[]'::jsonb))
  from (
    select jsonb_build_array(round(avg(x)::numeric, 2), round(avg(y)::numeric, 2), count(*) filter (where done), count(*)) as p
    from pts, cell
    group by case when cell.s = 0 then x else floor(x / cell.s) end, case when cell.s = 0 then y else floor(y / cell.s) end
  ) g
$function$
;

CREATE OR REPLACE FUNCTION public.my_list_map(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_west double precision DEFAULT '-180'::integer, p_south double precision DEFAULT '-90'::integer, p_east double precision DEFAULT 180, p_north double precision DEFAULT 90, p_cell double precision DEFAULT 10, p_whole integer DEFAULT 4000, p_single integer DEFAULT 600, p_fact text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with size as (
    select coalesce(case when p_part is null
      then (select z.members from public.list_sizes z where z.list_id = p_list_id)
      else (select c.members from public.list_place_counts c where c.list_id = p_list_id and c.place_id = p_part)
    end, 0) <= p_whole as whole
  ),
  r as (select entity_id from public.my_reached_entities()),
  -- Only a list with countries on it needs their codes.
  land as materialized (
    select e.id, e.natural_key from public.entity_types t join public.entities e on e.entity_type_id = t.id
    where t.key = 'country' and exists (select 1 from public.list_types ty where ty.list_id = p_list_id and ty.entity_type_id = t.id)
  ),
  pts as materialized (
    select lm.entity_id as id, lm.lng, lm.lat, land.natural_key as iso,
           -- Web Mercator on a 1000 x 1000 square, as in src/lib/geo.ts.
           (lm.lng + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, lm.lat))) / 2)) / pi()) / 2 * 1000 as y,
           lm.entity_id in (select entity_id from r) and not exists (
             select 1 from public.list_tick_exceptions x
             where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id) as done
    from public.list_members lm
    left join land on land.id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded and lm.lat is not null and lm.lng is not null
      and (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and ((select whole from size) or (lm.lng between p_west and p_east and lm.lat between p_south and p_north))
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
$function$
;

CREATE OR REPLACE FUNCTION public.list_parts(p_list_id bigint)
 RETURNS TABLE(entity_id bigint, name text, members integer, part_type text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with anc as (
    select case when t.key = 'territory' then 'country' else t.key end as part_type, c.place_id as ancestor_id, c.members as n
    -- From the few hundred countries to the list, not from the thousands of cities on it.
    from public.entity_types t
    join public.entities a on a.entity_type_id = t.id
    cross join lateral (select x.place_id, x.members from public.list_place_counts x where x.list_id = p_list_id and x.place_id = a.id offset 0) c
    where t.key in ('continent', 'country', 'territory')
  ),
  pick as (
    select case when (select count(*) from anc where part_type = 'continent') >= 2 then 'continent' else 'country' end as k
  )
  select a.ancestor_id, e.canonical_name, a.n, a.part_type
  from anc a join pick on a.part_type = pick.k
  join public.entities e on e.id = a.ancestor_id
  where (select z.members from public.list_sizes z where z.list_id = p_list_id) > 8
    and (select count(*) from anc, pick where anc.part_type = pick.k) between 2 and 60
  order by a.n desc, e.canonical_name
$function$
;

CREATE OR REPLACE FUNCTION public.list_basics(p_list bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('total', coalesce((select z.members from public.list_sizes z where z.list_id = p_list), 0),
    'ranked', exists (select 1 from public.list_members m where m.list_id = p_list and not m.excluded and m.rank is not null),
    'years', (select count(x.year_num) > count(*) / 2 from (
      select m.year_num from public.list_members m where m.list_id = p_list and not m.excluded limit 2000) x))
$function$
;

CREATE OR REPLACE FUNCTION public.my_part_pills(p_list bigint, p_city bigint DEFAULT NULL::bigint)
 RETURNS TABLE(entity_id bigint, name text, part_type text, members integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with cand as materialized (
    select c.place_id, e.canonical_name as name, case t.key when 'territory' then 'country' else t.key end as kind, c.members
    from public.list_sizes z
    -- Largest first, so the thousands of small places stay unread.
    cross join lateral (select x.place_id, x.members from public.list_place_counts x
      where x.list_id = p_list and x.members < z.members and x.members >= least(10, greatest(2, z.members / 10)) offset 0) c
    join public.entities e on e.id = c.place_id
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
    where z.list_id = p_list
  ),
  hit as materialized (
    select pc.place_id, count(distinct pc.entity_id) as n
    from public.my_reached_entities() r
    -- offset 0: looks up the few things you reached, instead of reading every place of the list.
    cross join lateral (select m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id and m.list_id = p_list offset 0) pc
    where exists (select 1 from public.list_members lm where lm.list_id = p_list and lm.entity_id = pc.entity_id and not lm.excluded offset 0)
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = pc.entity_id)
    group by 1
  ),
  mine as materialized (
    select c.*, coalesce(h.n, 0) as n, f.id is not null as followed
    from cand c
    left join hit h using (place_id)
    left join public.my_shown_parts(p_list) f(id) on f.id = c.place_id
    where f.id is not null or h.n > 0
  ),
  -- Of a place and one inside it with the same ticks the inner one says more, and a continent only comes when nothing smaller does.
  fits as (
    select a.place_id, a.followed, row_number() over (order by a.followed desc, a.n desc, a.n::float / a.members desc, a.place_id) as nr
    from mine a
    where a.followed
      or (a.kind <> 'continent' or not exists (select 1 from mine b where b.kind <> 'continent'))
        and not exists (select 1 from mine b
                        join public.containment_closure cc on cc.descendant_id = b.place_id and cc.ancestor_id = a.place_id
                          and cc.kind = 'geographic' and cc.depth > 0
                        where b.n = a.n)
  ),
  near as (
    select c.place_id from cand c
    join public.containment_closure cc on cc.descendant_id = p_city and cc.ancestor_id = c.place_id and cc.kind = 'geographic'
    where c.kind <> 'continent'
    order by cc.depth limit 1
  ),
  yours as materialized (
    select place_id, nr from fits
    where nr <= case when exists (select 1 from near where place_id not in (select place_id from fits where nr <= 3)) and not (nr = 3 and followed) then 2 else 3 end
    union all
    select place_id, 4 from near where place_id not in (select place_id from fits where nr <= 3)
  ),
  more as (
    select c.place_id, 4 + row_number() over (order by up.depth nulls last, c.kind = 'continent' desc, c.kind = 'country' desc, c.members desc, c.place_id) as nr
    from cand c
    left join (
      select cc.ancestor_id, min(cc.depth) as depth from yours y
      cross join lateral (select x.ancestor_id, x.depth from public.containment_closure x
        where x.descendant_id = y.place_id and x.kind = 'geographic' and x.depth > 0 offset 0) cc
      group by 1) up on up.ancestor_id = c.place_id
    where c.place_id not in (select place_id from yours)
  ),
  pick as (
    select * from yours
    union all
    select * from more where nr - 4 <= case (select count(*) from yours) when 0 then 3 when 1 then 1 else 0 end
  )
  select c.place_id, c.name, c.kind, c.members
  from pick x join cand c using (place_id)
  order by x.nr
  limit 3
$function$
;

CREATE OR REPLACE FUNCTION public.list_part_trail(p_list_id bigint, p_part_id bigint)
 RETURNS TABLE(entity_id bigint, name text, part_type text, members integer, code text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select e.id, e.canonical_name, t.key, c.members,
         case when t.key in ('country', 'territory') then e.natural_key end
  from (select p_part_id as id union
        select cc.ancestor_id from public.containment_closure cc where cc.descendant_id = p_part_id and cc.kind = 'geographic') up
  cross join lateral (select x.members from public.list_place_counts x where x.list_id = p_list_id and x.place_id = up.id offset 0) c
  join public.entities e on e.id = up.id
  join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
  where exists (select 1 from public.list_place_counts own where own.list_id = p_list_id and own.place_id = p_part_id)
$function$
;

CREATE OR REPLACE FUNCTION public.my_long_list_page(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'az'::text, p_limit integer DEFAULT 16, p_offset integer DEFAULT 0, p_filter text DEFAULT 'all'::text, p_q text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  want int := least(greatest(p_limit, 1), 500) + greatest(p_offset, 0);
  reached bigint[]; own bigint[]; been bigint[]; off bigint[]; top bigint[] := '{}'; rest bigint[] := '{}'; more bigint[];
  v_total int; v_done int; v_through int; v_near int := 0; word text := nullif(public.f_unaccent(trim(coalesce(p_q, ''))), ''); few bigint[]; found bigint[]; page jsonb; skip bigint[] := '{}';
begin
  -- What this can't do faster: another order over everything, one letter, or words that half the list has.
  if word is not null then
    if length(word) < 2 then return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset); end if;
    found := array(select c from public.search_candidates(p_q) c);
    -- The name search stops at four thousand: there may be more, so count them all the slow way.
    if cardinality(found) >= 4000 then return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset); end if;
    select coalesce(array_agg(m.entity_id), '{}') into few from public.list_members m
      where m.list_id = p_list_id and m.entity_id in (
        select unnest(found)
        union
        select pc.entity_id from public.list_member_places pc join public.entities pe on pe.id = pc.place_id
        where pc.list_id = p_list_id and pe.name_key ~>=~ word and pe.name_key ~<~ (word || chr(1114111)));
    if cardinality(few) >= 4000 then return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset); end if;
  elsif p_filter not in ('logged', 'through', 'later') and p_sort not in ('logged', 'az', 'stars') then
    return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset);
  end if;
  if p_part is null then select s.members into v_total from public.list_sizes s where s.list_id = p_list_id;
  else select c.members into v_total from public.list_place_counts c where c.list_id = p_list_id and c.place_id = p_part; end if;

  select coalesce(array_agg(lm.entity_id), '{}'), coalesce(array_agg(lm.entity_id) filter (where exists (
      select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
      where l.user_id = (select auth.uid()) and l.status = 'logged' and coalesce(mg.surviving_id, l.entity_id) = lm.entity_id)), '{}')
    into reached, own
    -- offset 0: looks the few things you reached up on the list, instead of reading the list.
    from public.my_reached_entities() r cross join lateral (
      select m.entity_id from public.list_members m join public.entities e on e.id = m.entity_id
      where m.list_id = p_list_id and m.entity_id = r.entity_id and not m.excluded offset 0) lm
    where p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id);
  select coalesce(array_agg(x.entity_id), '{}') into off from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id;
  select count(*), count(*) filter (where id <> all (own)) into v_done, v_through from unnest(reached) id where id <> all (off);

  if word is null and p_filter in ('logged', 'through') then few := reached;
  elsif word is null and p_filter = 'later' then
    select coalesce(array_agg(distinct coalesce(mg.surviving_id, l.entity_id)), '{}') into few
      from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
      where l.user_id = (select auth.uid()) and l.status = 'wishlisted';
  end if;
  -- Few enough to look at all of them: what you typed, ticked or saved.
  if few is not null then
    page := public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset, null, few);
    return page || jsonb_build_object('total', coalesce(v_total, 0), 'done', v_done, 'through', v_through, 'ranked', null, 'years', null,
      'rated', exists (select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
        where l.user_id = (select auth.uid()) and l.status = 'logged' and l.rating is not null and coalesce(mg.surviving_id, l.entity_id) = any (own)));
  end if;

  -- What is still open: as below, without the ticked ones. What you unticked on this list is open again.
  if p_filter = 'notyet' then
    skip := array(select id from unnest(reached) id where id <> all (off));
    reached := array(select id from unnest(reached) id where id = any (off));
    want := want + cardinality(reached);
  end if;
  if p_sort = 'stars' then top := reached; end if;
  if p_sort = 'logged' then
    top := reached;
    -- Then things in the countries you have been to.
    select coalesce(array_agg(e.id), '{}') into been from public.my_reached_entities() r join public.entities e on e.id = r.entity_id
      join public.entity_types t on t.id = e.entity_type_id and t.key in ('country', 'territory');
    if cardinality(reached) < want and cardinality(been) > 0 then
      select coalesce(sum(c.members), 0) into v_near from public.list_place_counts c where c.list_id = p_list_id and c.place_id = any (been);
      if p_part is not null and coalesce(v_total, 0) <= 5000 then
        -- A small part: look at everything in it.
        select array_agg(x.id) into more from (
          select e.id from public.list_member_places n join public.entities e on e.id = n.entity_id
          where n.list_id = p_list_id and n.place_id = p_part and e.id <> all (reached) and e.id <> all (skip)
            and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
            and exists (select 1 from public.list_member_places pc where pc.entity_id = e.id and pc.list_id = p_list_id and pc.place_id = any (been))
          order by e.sort_key, e.id limit want) x;
      elsif v_near > 5000 then
        -- Many: go through the names from A to Z until there are enough. "offset 0" keeps each test per name: without it
        -- the database may read and sort all of them first, which it did for somebody who has been to many countries.
        select array_agg(x.id) into more from (
          select lm.entity_id as id from public.list_members lm
          where lm.list_id = p_list_id and not lm.excluded and lm.entity_id <> all (reached) and lm.entity_id <> all (skip)
            and exists (select 1 from public.list_member_places pc where pc.entity_id = lm.entity_id and pc.list_id = p_list_id and pc.place_id = any (been) offset 0)
            and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id offset 0))
          order by lm.sort_key, lm.entity_id limit want) x;
      elsif v_near > 0 then
        select array_agg(x.id) into more from (
          select e.id from (select distinct pc.entity_id from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = any (been)) n
          join public.entities e on e.id = n.entity_id
          where e.id <> all (reached) and e.id <> all (skip) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
            and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id))
          order by e.sort_key, e.id limit want) x;
      end if;
      top := top || coalesce(more, '{}');
    end if;
  end if;

  if cardinality(top) < want and p_part is not null and coalesce(v_total, 0) <= 5000 then
    select coalesce(array_agg(x.id), '{}') into rest from (
      select e.id from public.list_member_places n join public.entities e on e.id = n.entity_id
      where n.list_id = p_list_id and n.place_id = p_part and e.id <> all (top) and e.id <> all (skip)
        and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
      order by e.sort_key, e.id limit want) x;
  elsif cardinality(top) < want then
    select coalesce(array_agg(x.id), '{}') into rest from (
      select lm.entity_id as id from public.list_members lm
      where lm.list_id = p_list_id and not lm.excluded and lm.entity_id <> all (top) and lm.entity_id <> all (skip)
        and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id offset 0))
      order by lm.sort_key, lm.entity_id limit want) x;
  end if;

  return public.my_list_page(p_list_id, p_part, p_filter, p_sort, null, p_limit, p_offset, null, top || rest)
    || jsonb_build_object('total', coalesce(v_total, 0), 'matched', coalesce(v_total, 0) - case when p_filter = 'notyet' then v_done else 0 end, 'done', v_done, 'through', v_through, 'ranked', null, 'years', null,
      'rated', exists (select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
        where l.user_id = (select auth.uid()) and l.status = 'logged' and l.rating is not null and coalesce(mg.surviving_id, l.entity_id) = any (own)));
end $function$
;
