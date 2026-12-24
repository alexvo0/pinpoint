-- Joining what somebody typed (my_known()) with 5,000 artists on board: a name goes before another name of somebody else
-- ("Santana" is the band, not Carlos), "beatles" finds The Beatles, and names are looked up in an ordinary index.
create index entity_aliases_plain on public.entity_aliases (public.f_unaccent(alias) text_pattern_ops);

create or replace function public.known_on_list(p_user uuid, p_list bigint) returns table (mine bigint, ours bigint, name text)
language sql stable security definer set search_path = '' as $$
  with on_it as materialized (
    select e.id, e.entity_type_id, e.canonical_name, e.status, e.created_by, t.primitive, t.key
    from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id
    where m.list_id = p_list and not m.excluded
  ), typed as (
    select o.id as mine, o.entity_type_id as type_id, o.canonical_name as name, public.f_unaccent(o.canonical_name) as s from on_it o
    where o.created_by = p_user and o.status in ('draft', 'unchecked') and o.primitive <> 'place' and o.key <> 'other'
    union
    select null, (select id from public.entity_types where key = 'artist'), min(trim(a.value ->> 'name')), public.f_unaccent(trim(a.value ->> 'name'))
    from on_it o join public.logs l on l.entity_id = o.id and l.user_id = p_user
    cross join lateral jsonb_array_elements(case when jsonb_typeof(l.fields -> 'acts') = 'array' then l.fields -> 'acts' else '[]' end) a
    where a.value ->> 'id' is null and trim(a.value ->> 'name') <> '' group by 4
  )
  -- With and without "The" in front.
  , ways as materialized (select t.*, array[t.s, 'the ' || t.s, regexp_replace(t.s, '^the ', '')] as all_s from typed t)
  select t.mine, x.ids[1], t.name
  from ways t cross join lateral (
    -- Exactly this name first, then with or without "The", then another name.
    select array_agg(distinct c.id) filter (where c.o = c.best) as ids from (
      select f.id, min(f.o) as o, min(min(f.o)) over () as best from (
        select i.id, case when i.name_key = t.s then 0 else 1 end as o from public.entities i where i.name_key = any (t.all_s) and i.status = 'active' and i.entity_type_id = t.type_id
        union all
        select a.entity_id, 2 from public.entity_aliases a join public.entities i on i.id = a.entity_id and i.status = 'active' and i.entity_type_id = t.type_id
        where public.f_unaccent(a.alias) = any (t.all_s)) f
      group by f.id) c) x
  where cardinality(x.ids) = 1
    and not exists (select 1 from public.kept_apart k where k.user_id = p_user and k.entity_id = x.ids[1] and k.name = t.s)
$$;
