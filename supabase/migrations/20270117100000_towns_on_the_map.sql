-- The pop-up on a map says the town of a building that is linked to no city of ours, as its row on the list does
-- (attributes.city; Alex, 29 December 2026: one list, one sort of place).
do $$
declare d text := pg_get_functiondef('public.my_list_things(bigint,bigint[])'::regprocedure);
  a text := '''place'', coalesce((select string_agg(p.name';
begin
  if strpos(d, a) = 0 then raise exception 'my_list_things has changed, look at this step again'; end if;
  execute replace(d, a, '''place'', coalesce((select case when bool_or(p.city) then '''' else coalesce((select nullif(t.attributes ->> ''city'', '''') || '', '' from public.entities t where t.id = th.id), '''') end || string_agg(p.name');
end $$;
