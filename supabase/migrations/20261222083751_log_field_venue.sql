-- Venue field for musicals (Alex, 22 Dec 2026). The musical is the item; the log records where it was seen.
-- Choices come from the item itself: entities.attributes.venues =
--   [{"name": "Victoria Palace Theatre", "city": "London", "wikidata": "Q..."}, ...]
-- The log stores the pick (or a typed name) in logs.fields.venue = {"name", "city", "wikidata"?}.
insert into public.log_field_defs (key, label, input_type, storage, column_name, options, description) values
  ('venue', 'Theatre', 'select', 'fields', null, '[]',
   'Musicals. Choices from entities.attributes.venues, plus a typed name. Stored in logs.fields.venue.');
update public.log_field_defs
  set description = 'Race tracks; Seat area for musicals. Short text with suggestions from options_override per type. Stored in logs.fields.stand.'
  where key = 'stand';
