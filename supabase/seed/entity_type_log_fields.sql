-- Switches per log type from the log fields register. Run after the data move creates
-- entity_types (and again after adding a type). Rows for type keys that don't exist are skipped.
-- Repeat visits are always separate logs (entity_types.repeatable); the count is worked out from them.
with s(type_key, field_key, placement, position, label_override) as (values
  ('country',    'status',     'first',  1, null),
  ('country',    'date',       'first',  2, 'First time'),
  ('country',    'visibility', 'button', 3, null),
  ('climb',      'rating',     'first',  1, null),
  ('climb',      'date',       'first',  2, null),
  ('climb',      'photos',     'button', 3, null),
  ('climb',      'companions', 'button', 4, null),
  ('climb',      'note',       'button', 5, null),
  ('climb',      'visibility', 'button', 6, null),
  ('race_track', 'series',     'first',  1, null),
  ('race_track', 'date',       'first',  2, null),
  ('race_track', 'stand',      'first',  3, null),
  ('race_track', 'companions', 'button', 4, null),
  ('race_track', 'photos',     'button', 5, null),
  ('race_track', 'note',       'button', 6, null),
  ('race_track', 'visibility', 'button', 7, null),
  ('stadium',    'date',       'first',  1, null),
  ('stadium',    'photos',     'button', 2, null),
  ('stadium',    'companions', 'button', 3, null),
  ('stadium',    'note',       'button', 4, null),
  ('stadium',    'visibility', 'button', 5, null),
  ('festival',   'date',       'first',  1, null),
  ('festival',   'photos',     'button', 2, null),
  ('festival',   'companions', 'button', 3, null),
  ('festival',   'note',       'button', 4, null),
  ('festival',   'visibility', 'button', 5, null),
  ('restaurant', 'rating',     'first',  1, null),
  ('restaurant', 'photos',     'first',  2, null),
  ('restaurant', 'companions', 'first',  3, null),
  ('restaurant', 'date',       'first',  4, null),
  ('restaurant', 'best_dish',  'button', 5, null),
  ('restaurant', 'note',       'button', 6, null),
  ('restaurant', 'visibility', 'button', 7, null),
  ('mcdonalds',  'date',       'first',  1, null),
  ('mcdonalds',  'photos',     'button', 2, null),
  ('mcdonalds',  'visibility', 'button', 3, null),
  ('car',        'mode',       'first',  1, null),
  ('car',        'date',       'first',  2, null),
  ('car',        'rating',     'button', 3, null),
  ('car',        'photos',     'button', 4, null),
  ('car',        'visibility', 'button', 5, null),
  ('lego_set',   'status',     'first',  1, null),
  ('lego_set',   'progress',   'first',  2, null),
  ('lego_set',   'date',       'first',  3, 'Started'),
  ('lego_set',   'photos',     'button', 4, null),
  ('lego_set',   'note',       'button', 5, null),
  ('lego_set',   'visibility', 'button', 6, null)
)
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, label_override)
select t.id, s.field_key, s.placement, s.position, s.label_override
from s join public.entity_types t on t.key = s.type_key
on conflict (entity_type_id, field_key) do update
  set placement = excluded.placement, position = excluded.position, label_override = excluded.label_override;

update public.entity_types set repeatable = true where key in ('race_track', 'car', 'mcdonalds');
update public.entity_types set status_labels = '{"logged":"Own","wishlisted":"Want"}' where key = 'lego_set';
update public.entity_types set status_labels = '{"logged":"Visited","wishlisted":"Want to go"}' where key = 'country';
