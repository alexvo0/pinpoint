-- Searching in McDonald's (41,000 things) made the whole app wait, and answers ran out of time (Alex, 29 Dec 2026). Two questions read
-- far more than they need:
-- 1. list_close_by(), asked five times with every search: the row rule keeps the map index from narrowing it, so it walked through
--    every thing we have.
-- 2. my_list_page() with a search read every place link of the list (136,000) to find those of a place that begins with the words.

-- What is close to a spot, from the map index. Only ids, and never a draft of somebody else, as things_near() does.
create function public.close_candidates(p_lat float8, p_lng float8, p_metres int) returns table (id bigint, metres float8)
language sql stable security definer rows 50 set search_path = '' as $$
  with spot as (select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g where p_lat between -90 and 90 and p_lng between -180 and 180)
  select e.id, extensions.st_distance(e.geog, spot.g) from spot
  join public.entities e on extensions.st_dwithin(e.geog, spot.g, least(greatest(p_metres, 0), 2000))
  where e.status <> 'draft' or e.created_by = (select auth.uid())
$$;
revoke all on function public.close_candidates(float8, float8, int) from public;
grant execute on function public.close_candidates(float8, float8, int) to anon, authenticated;

create or replace function public.list_close_by(p_list bigint, p_lat float8, p_lng float8, p_metres int default 150)
returns table (id bigint, name text, slug text, type text, attributes jsonb, metres int)
language sql stable set search_path = '' as $$
  select e.id, e.canonical_name, e.slug, t.key, e.attributes, round(c.metres)::int
  from public.close_candidates(p_lat, p_lng, p_metres) c
  cross join lateral (select m.entity_id from public.list_members m where m.list_id = p_list and m.entity_id = c.id and not m.excluded offset 0) m
  join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id
  order by c.metres, e.id limit 5
$$;

-- For several spots in one question: which of them (counted from 1) the list has something at already.
create function public.list_has_close(p_list bigint, p_lats float8[], p_lngs float8[], p_metres int default 150) returns int[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(s.nr::int order by s.nr), '{}') from (select * from unnest(p_lats, p_lngs) with ordinality u(lat, lng, nr) limit 20) s
  where exists (select 1 from public.close_candidates(s.lat, s.lng, p_metres) c
    cross join lateral (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = c.id and not m.excluded offset 0) m offset 0)
$$;
revoke all on function public.list_has_close(bigint, float8[], float8[], int) from public;
grant execute on function public.list_has_close(bigint, float8[], float8[], int) to anon, authenticated;

-- Changed inside the function as it is now, so other changes to it stay.
do $do$
declare
  page regprocedure := 'public.my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)'::regprocedure;
  d text := pg_get_functiondef(page);
  a text := $a$    select distinct pc.entity_id from qs, public.list_member_places pc
    join public.entities pe on pe.id = pc.place_id
    where qs.q is not null and pc.list_id = p_list_id and pe.name_key ~>=~ qs.q and pe.name_key ~<~ (qs.q || chr(1114111))
$a$;
begin
  if strpos(d, a) = 0 then raise exception 'my_list_page has changed'; end if;
  execute replace(d, a, $b$    -- From the names to the places to what is in them, each step a lookup (offset 0): never through every place of the list.
    select distinct pc.entity_id from qs
    cross join lateral (select pe.id from public.entities pe where pe.name_key ~>=~ qs.q and pe.name_key ~<~ (qs.q || chr(1114111))
      and exists (select 1 from public.list_place_counts c where c.list_id = p_list_id and c.place_id = pe.id offset 0) offset 0) pl
    cross join lateral (select x.entity_id from public.list_member_places x where x.list_id = p_list_id and x.place_id = pl.id offset 0) pc
    where qs.q is not null
$b$);
end $do$;
