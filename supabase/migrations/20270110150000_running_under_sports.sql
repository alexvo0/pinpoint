-- Running is a category under Sports, not a theme of its own (Alex, 29 Dec 2026). The theme never held a list.
delete from public.themes t where t.key = 'running'
  and not exists (select 1 from public.entity_type_themes x where x.theme_id = t.id)
  and not exists (select 1 from public.list_themes x where x.theme_id = t.id);
