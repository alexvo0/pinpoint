-- Design round, Alex 22 Dec 2026: optional car generation; stars only on restaurants, towns, climbs; date always asked, year is enough.
-- Choices come from the car model: entities.attributes.generations = [{"from": 1964, "name": "901"}, {"from": 1994, "name": "993"}, ...]
-- The log stores the first year: logs.fields.generation = 1994.
insert into public.log_field_defs (key, label, input_type, storage, column_name, options, description) values
  ('generation', 'Generation', 'select', 'fields', null, '[]',
   'Car models, optional, only where entities.attributes.generations is known. Shown as "from 1994"; stores the first year in logs.fields.generation.');
update public.log_field_defs
  set description = 'Stars 0.5 to 5 in half steps, stored 1 to 10, shown with a word. Only restaurants, towns and climbs.'
  where key = 'rating';
update public.log_field_defs
  set description = 'Always asked. A year alone is enough (occurred_precision year); month and day optional. Label per type: When, First time, Started.'
  where key = 'date';
