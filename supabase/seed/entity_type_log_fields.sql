-- Switches per log type from the log fields register. Run after the data move creates
-- entity_types (and again after adding a type). Rows for type keys that don't exist are skipped.
-- Stars only on restaurants, towns (capital, city), climbs, films and books. Date on every type (year is enough).
-- Car generation only shows when the model has entities.attributes.generations.
-- Rows removed from here are not deleted by re-running: delete stale switches by hand.
-- Repeat visits are always separate logs (entity_types.repeatable); the count is worked out from them.
with s(type_key, field_key, placement, position, label_override, options_override) as (values
  ('country',    'status',     'first',  1, null, null::jsonb),
  ('country',    'date',       'first',  2, 'First time', null::jsonb),
  ('country',    'visibility', 'button', 3, null, null::jsonb),
  ('capital',    'status',     'first',  1, null, null::jsonb),
  ('capital',    'rating',     'first',  2, null, null::jsonb),
  ('capital',    'date',       'first',  3, 'First time', null::jsonb),
  ('capital',    'visibility', 'button', 4, null, null::jsonb),
  ('city',       'status',     'first',  1, null, null::jsonb),
  ('city',       'rating',     'first',  2, null, null::jsonb),
  ('city',       'date',       'first',  3, 'First time', null::jsonb),
  ('city',       'visibility', 'button', 4, null, null::jsonb),
  ('climb',      'rating',     'first',  1, null, null::jsonb),
  ('climb',      'date',       'first',  2, null, null::jsonb),
  ('climb',      'photos',     'button', 3, null, null::jsonb),
  ('climb',      'companions', 'button', 4, null, null::jsonb),
  ('climb',      'note',       'button', 5, null, null::jsonb),
  ('climb',      'visibility', 'button', 6, null, null::jsonb),
  ('race_track', 'series',     'first',  1, null, null::jsonb),
  ('race_track', 'date',       'first',  2, null, null::jsonb),
  ('race_track', 'stand',      'first',  3, null, null::jsonb),
  ('race_track', 'companions', 'button', 4, null, null::jsonb),
  ('race_track', 'photos',     'button', 5, null, null::jsonb),
  ('race_track', 'note',       'button', 6, null, null::jsonb),
  ('race_track', 'visibility', 'button', 7, null, null::jsonb),
  ('stadium',    'date',       'first',  1, null, null::jsonb),
  ('stadium',    'photos',     'button', 2, null, null::jsonb),
  ('stadium',    'companions', 'button', 3, null, null::jsonb),
  ('stadium',    'note',       'button', 4, null, null::jsonb),
  ('stadium',    'visibility', 'button', 5, null, null::jsonb),
  ('festival',   'date',       'first',  1, null, null::jsonb),
  ('festival',   'photos',     'button', 2, null, null::jsonb),
  ('festival',   'companions', 'button', 3, null, null::jsonb),
  ('festival',   'note',       'button', 4, null, null::jsonb),
  ('festival',   'visibility', 'button', 5, null, null::jsonb),
  ('restaurant', 'rating',     'first',  1, null, null::jsonb),
  ('restaurant', 'photos',     'first',  2, null, null::jsonb),
  ('restaurant', 'companions', 'first',  3, null, null::jsonb),
  ('restaurant', 'date',       'first',  4, null, null::jsonb),
  ('restaurant', 'best_dish',  'button', 5, null, null::jsonb),
  ('restaurant', 'note',       'button', 6, null, null::jsonb),
  ('restaurant', 'visibility', 'button', 7, null, null::jsonb),
  ('mcdonalds',  'date',       'first',  1, null, null::jsonb),
  ('mcdonalds',  'photos',     'button', 2, null, null::jsonb),
  ('mcdonalds',  'visibility', 'button', 3, null, null::jsonb),
  ('car',        'mode',       'first',  1, null, null::jsonb),
  ('car',        'generation', 'first',  2, null, null::jsonb),
  ('car',        'date',       'first',  3, null, null::jsonb),
  ('car',        'photos',     'button', 4, null, null::jsonb),
  ('car',        'visibility', 'button', 5, null, null::jsonb),
  ('lego_set',   'status',     'first',  1, null, null::jsonb),
  ('lego_set',   'progress',   'first',  2, null, null::jsonb),
  ('lego_set',   'date',       'first',  3, 'Started', null::jsonb),
  ('lego_set',   'photos',     'button', 4, null, null::jsonb),
  ('lego_set',   'note',       'button', 5, null, null::jsonb),
  ('lego_set',   'visibility', 'button', 6, null, null::jsonb),
  ('musical',    'venue',      'first',  1, null, null),
  ('musical',    'stand',      'first',  2, 'Seat area',
   '["Stalls","Dress circle","Royal circle","Grand circle","Upper circle","Balcony","Box","Orchestra","Mezzanine"]'),
  ('musical',    'date',       'first',  3, null, null),
  ('musical',    'companions', 'button', 4, null, null),
  ('musical',    'photos',     'button', 5, null, null),
  ('musical',    'note',       'button', 6, null, null),
  ('musical',    'visibility', 'button', 7, null, null),
  ('film',       'rating',     'first',  1, null, null),
  ('film',       'date',       'first',  2, null, null),
  ('film',       'note',       'button', 3, null, null),
  ('film',       'companions', 'button', 4, null, null),
  ('film',       'visibility', 'button', 5, null, null),
  ('book',       'rating',     'first',  1, null, null),
  ('book',       'date',       'first',  2, 'Finished', null),
  ('book',       'note',       'button', 3, null, null),
  ('book',       'visibility', 'button', 4, null, null),
  ('museum',     'date',       'first',  1, null, null),
  ('museum',     'photos',     'button', 2, null, null),
  ('museum',     'companions', 'button', 3, null, null),
  ('museum',     'note',       'button', 4, null, null),
  ('museum',     'visibility', 'button', 5, null, null),
  ('event',      'date',       'first',  1, null, null),
  ('event',      'companions', 'button', 2, null, null),
  ('event',      'photos',     'button', 3, null, null),
  ('event',      'stand',      'button', 4, null, null),
  ('event',      'note',       'button', 5, null, null),
  ('event',      'visibility', 'button', 6, null, null),
  ('rail_journey','date',      'first',  1, null, null),
  ('rail_journey','companions','button', 2, null, null),
  ('rail_journey','photos',    'button', 3, null, null),
  ('rail_journey','note',      'button', 4, null, null),
  ('rail_journey','visibility','button', 5, null, null)
)
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, label_override, options_override)
select t.id, s.field_key, s.placement, s.position, s.label_override, s.options_override::jsonb
from s join public.entity_types t on t.key = s.type_key
on conflict (entity_type_id, field_key) do update
  set placement = excluded.placement, position = excluded.position,
      label_override = excluded.label_override, options_override = excluded.options_override;

update public.entity_types set repeatable = true where key in ('race_track', 'stadium', 'festival', 'restaurant', 'mcdonalds', 'car', 'musical', 'film', 'book', 'museum', 'event', 'rail_journey');
update public.entity_types set status_labels = '{"logged":"Own","wishlisted":"Want"}' where key = 'lego_set';
update public.entity_types set status_labels = '{"logged":"Seen","wishlisted":"Want to see"}' where key = 'musical';
update public.entity_types set status_labels = '{"logged":"Eaten here","wishlisted":"Want to go"}' where key = 'restaurant';
update public.entity_types set status_labels = '{"logged":"Been","wishlisted":"Want to go"}' where key = 'festival';
update public.entity_types set status_labels = '{"logged":"Seen","wishlisted":"Want to see"}' where key = 'film';
update public.entity_types set status_labels = '{"logged":"Read","wishlisted":"Want to read"}' where key = 'book';
update public.entity_types set status_labels = '{"logged":"Been","wishlisted":"Want to go"}' where key = 'event';
update public.entity_types set status_labels = '{"logged":"Done","wishlisted":"Want to go"}' where key = 'rail_journey';
