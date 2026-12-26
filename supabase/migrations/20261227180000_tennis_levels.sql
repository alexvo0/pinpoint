-- Tennis tournaments have parts by their level (Grand Slam, 1000, 500, 250), as Alex asked for this list.
-- The category came with the list, put live from the back-end, so a database without it gets nothing.
set lock_timeout = '8s';

insert into public.category_facts (entity_type_id, key, own_name)
select id, 'level', 'Tennis {}' from public.entity_types where key = 'tennis_tournament'
on conflict do nothing;

select public.refresh_types(array(
  select distinct f.entity_id from public.list_facts_of() f
  join public.entity_types t on t.id = f.entity_type_id
  where t.key = 'tennis_tournament'));
