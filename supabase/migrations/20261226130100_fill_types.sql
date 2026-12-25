-- Fills the types of the lists that have them, apart from the change of the tables so that nobody waits for it.
set lock_timeout = '8s';
select public.refresh_types(array(select distinct entity_id from public.list_facts_of()));

-- Names that don't read well in "{} museums".
update public.category_types c set own_name = v.own
  from public.entity_types t, (values ('ships', 'Ship museums'), ('world cultures', 'World culture museums')) v(value, own)
  where t.id = c.entity_type_id and t.key = 'museum' and c.key = 'museum_type' and c.value = v.value;
analyze public.list_member_places;
analyze public.list_place_counts;
analyze public.category_types;
