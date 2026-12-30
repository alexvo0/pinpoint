-- Which themes each category (entity type) sits in. Run after the data move creates entity_types, and again after
-- adding a type. Rows for type keys that don't exist are skipped. Themes never affect counts.
-- Themes are changed on /admin/categories. This file only fills in categories that have none yet.
with s(type_key, theme_key) as (values
  ('continent',     'travel'),
  ('country',       'travel'),
  ('city',          'travel'),
  ('capital',       'travel'),
  ('whs',           'travel'),
  ('wonder',        'travel'),
  ('national_park', 'travel'),
  ('national_park', 'nature'),
  ('rail_journey',  'transport'),
  ('station',       'transport'),
  ('restaurant',    'food'),
  ('stadium',       'sports'),
  ('climb',         'sports'),
  ('race_track',    'sports'),
  ('race_track',    'cars'),
  ('car',           'cars'),
  ('film',          'films'),
  ('book',          'books'),
  ('museum',        'culture'),
  ('musical',       'culture'),
  ('lego_set',      'games'),
  ('mcdonalds',     'food'),
  ('festival',      'music'),
  ('artist',        'music')
)
insert into public.entity_type_themes (entity_type_id, theme_id)
select t.id, th.id
from s
join public.entity_types t on t.key = s.type_key
join public.themes th on th.key = s.theme_key
where not exists (select 1 from public.entity_type_themes x where x.entity_type_id = t.id)
on conflict do nothing;

update public.entity_types c set shown_under_id = p.id
from public.entity_types p
where (c.key, p.key) in (('mcdonalds', 'restaurant'), ('whs_component', 'whs')) and c.shown_under_id is null
  and not exists (select 1 from public.catalogue_edits x where x.category_id = c.id);
