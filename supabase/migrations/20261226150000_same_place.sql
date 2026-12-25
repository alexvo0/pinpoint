-- Below a name stands where a thing is. When that is the same city on every line, it says nothing: then what the thing is and
-- which area it is in say more ("Road, Hout Bay"), and a flag that is the same everywhere goes (Alex, 25 December 2026).
set lock_timeout = '8s';

-- For a list, or one place on it: the city nearly everything is in, the country everything is in, and only with a city what
-- we know per thing: [what it is, the area]. The same for everybody, so the app keeps it.
create function public.list_same_place(p_list bigint, p_part bigint default null) returns jsonb
language sql stable set search_path = '' as $$
  with part as (
    select e.id, e.canonical_name as name, t.key from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.id = p_part
  ), size as (select z.members as n from public.list_sizes z where z.list_id = p_list
  ), most as (
    -- Only without a part. The largest places come first in the index.
    select e.canonical_name as name, t.key, c.members, size.n
    from size cross join public.list_place_counts c join public.entities e on e.id = c.place_id join public.entity_types t on t.id = e.entity_type_id
    where p_part is null and c.list_id = p_list and c.members >= size.n * 0.9 and t.key in ('city', 'country', 'territory')
  ), city as (
    select coalesce((select name from part where key = 'city'), (select name from most where key = 'city' order by members desc limit 1)) as name
  ), country as (
    select coalesce((select p.name from part p where p.key in ('country', 'territory')),
      (select e.canonical_name from public.containment_closure cc join public.entities e on e.id = cc.ancestor_id join public.entity_types t on t.id = e.entity_type_id
        where cc.descendant_id = (select id from part where key in ('city', 'state')) and cc.kind = 'geographic' and cc.depth > 0 and t.key in ('country', 'territory')
        order by cc.depth limit 1),
      (select m.name from most m where m.key in ('country', 'territory') and m.members = m.n order by m.name limit 1)) as name
  )
  select jsonb_build_object('city', city.name, 'country', country.name, 'things', case when city.name is null then '{}'::jsonb else (
    select coalesce(jsonb_object_agg(x.id, jsonb_build_array(x.what, x.area)), '{}') from (
      select e.id, nullif(trim(e.attributes ->> 'area'), '') as area,
        coalesce(nullif(trim(e.attributes ->> 'landmark_type'), ''),
          -- What kind of museum it is a computer often guessed ("Archaeology" for the Louvre): only when it is on a list somebody looked at.
          case when exists (select 1 from public.list_members o join public.lists l on l.id = o.list_id
              where o.entity_id = e.id and not o.excluded and l.owner_id is null and l.review_state <> 'unchecked' offset 0)
            then nullif(trim(e.attributes ->> 'museum_type'), '') end) as what
      from (select m.entity_id from public.list_members m where p_part is null and m.list_id = p_list and not m.excluded
        union all select p.entity_id from public.list_member_places p where p.list_id = p_list and p.place_id = p_part) m
      join public.entities e on e.id = m.entity_id
      where e.attributes ?| array['area', 'landmark_type', 'museum_type']
      limit 2000) x
    where x.area is not null or x.what is not null) end)
  from city, country
$$;
revoke execute on function public.list_same_place(bigint, bigint) from public;
grant execute on function public.list_same_place(bigint, bigint) to anon, authenticated;
