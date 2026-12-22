-- Which themes each category (entity type) sits in. Run after the data move creates entity_types, and again after
-- adding a type. Rows for type keys that don't exist are skipped. Themes never affect counts.
-- Rows removed from here are not deleted by re-running: delete stale ones by hand.
with s(type_key, theme_key) as (values
  ('continent',     'travel'),
  ('country',       'travel'),
  ('city',          'travel'),
  ('capital',       'travel'),
  ('whs',           'travel'),
  ('wonder',        'travel'),
  ('national_park', 'travel'),
  ('rail_journey',  'travel'),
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
  ('festival',      'music')
)
insert into public.entity_type_themes (entity_type_id, theme_id)
select t.id, th.id
from s
join public.entity_types t on t.key = s.type_key
join public.themes th on th.key = s.theme_key
on conflict do nothing;

update public.entity_types c set shown_under_id = p.id
from public.entity_types p
where (c.key, p.key) in (('mcdonalds', 'restaurant'), ('whs_component', 'whs'));
