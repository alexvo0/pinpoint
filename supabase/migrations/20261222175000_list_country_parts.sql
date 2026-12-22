-- The countries (and territories) of one continent on a list, with how many things each holds: the second row of chips.
create or replace function public.list_country_parts(p_list_id bigint, p_continent bigint)
returns table(entity_id bigint, name text, members integer)
language sql stable set search_path to ''
as $$
  select c.place_id, e.canonical_name, c.members
  from public.list_place_counts c
  join public.entities e on e.id = c.place_id
  join public.entity_types t on t.id = e.entity_type_id and t.key in ('country', 'territory')
  where c.list_id = p_list_id
    and exists (select 1 from public.containment_closure cc where cc.descendant_id = c.place_id and cc.ancestor_id = p_continent)
  order by c.members desc, e.canonical_name
  limit 80
$$;
revoke execute on function public.list_country_parts(bigint, bigint) from public;
grant execute on function public.list_country_parts(bigint, bigint) to anon, authenticated;
