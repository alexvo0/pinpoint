-- Lists browsed under other themes than their category's, by catalogue key. Run after loading the list.
-- Themes of a list are changed in the back-end. This file only fills in lists that have none of their own.
with s(catalogue_key, theme_key) as (values
  ('modern_season',   'sports'),
  ('modern_season',   'culture'),
  ('endurance_races', 'sports'),
  ('endurance_races', 'cars')
)
insert into public.list_themes (list_id, theme_id)
select l.id, th.id
from s
join public.catalogues c on c.key = s.catalogue_key
join public.lists l on l.catalogue_id = c.id and l.is_official and l.parent_list_id is null and l.derived_from_entity_id is null
join public.themes th on th.key = s.theme_key
where not exists (select 1 from public.list_themes x where x.list_id = l.id)
on conflict do nothing;
