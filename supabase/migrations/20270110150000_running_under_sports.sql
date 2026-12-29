-- Running is a category under Sports, not a theme of its own (Alex, 29 Dec 2026). The theme never held a list.
delete from public.themes t where t.key = 'running'
  and not exists (select 1 from public.entity_type_themes x where x.theme_id = t.id)
  and not exists (select 1 from public.list_themes x where x.theme_id = t.id);

-- Running and Art are only categories: what stands in them is an event and an artist, kinds we have (Alex, 29 Dec 2026).
insert into public.entity_types (key, name, plural, primitive, icon, hue, words, heading, used_for, counted, repeatable, status_labels)
values
  ('running', 'Running', 'things', 'event', 'PersonSimpleRun', 'cycling', 'running, marathon, marathons, half marathon', 'Running',
    'lists', 'done', true, '{"logged": "Been", "wishlisted": "Want to go"}'),
  ('art', 'Art', 'things', 'work', 'PaintBrush', 'art', 'art, artists, turner prize', 'Art',
    'lists', 'seen', true, '{"logged": "Seen", "wishlisted": "Want to see"}')
on conflict (key) do nothing;
insert into public.entity_type_themes (entity_type_id, theme_id)
select t.id, th.id from public.entity_types t join public.themes th on th.key = case t.key when 'running' then 'sports' else 'culture' end
where t.key in ('running', 'art')
on conflict do nothing;
<<<<<<< HEAD

-- A play is logged like a musical, so both are of one kind, called by what they are together.
update public.entity_types set name = 'Show', plural = 'shows',
  words = case when words like '%plays%' then words else concat_ws(', ', words, 'plays') end
where key = 'musical' and name = 'Musical';
=======
>>>>>>> origin/main
