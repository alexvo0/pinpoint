-- National parks and Hiking stand under Nature too, beside where they are. So do the lists of those categories, such as Munros.
insert into public.entity_type_themes (entity_type_id, theme_id)
select t.id, th.id from public.entity_types t join public.themes th on th.key = 'nature'
where t.key in ('national_park', 'walk')
on conflict do nothing;

-- A list with themes of its own no longer follows its category, so this one gets both. Not when somebody chose its themes in the back-end.
insert into public.list_themes (list_id, theme_id)
select l.id, th.id from public.lists l join public.themes th on th.key in ('nature', 'travel')
where l.slug = 'new-7-wonders-of-nature' and l.is_official
  and not exists (select 1 from public.list_themes x where x.list_id = l.id)
on conflict do nothing;
