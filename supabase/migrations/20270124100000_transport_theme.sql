-- A theme of its own for Transport (Alex, 30 Dec 2026), out of Travel. A category never has the name of its theme, so it holds
-- two: Flying (airports, airlines, plane types) and Trains (rail journeys, metro systems, stations, heritage railways).
-- Only rows about categories change: no list, thing, log or follow does.
set local lock_timeout = '8s';

-- After Cars. Themes behind it move up one, once.
update public.themes set position = position + 1 where position > (select position from public.themes where key = 'cars') and not exists (select 1 from public.themes where key = 'transport');
insert into public.themes (key, name, position) select 'transport', 'Transport', position + 1 from public.themes where key = 'cars' on conflict (key) do nothing;

-- The category that was called Transport becomes Trains. Its key stays, as every key does.
update public.entity_types set name = 'Trains', heading = 'Trains', plural = 'things', icon = 'Train', hue = 'cycling', words = 'trains, train, rail, railway, railways, trainspotting' where key = 'transport';
insert into public.entity_types (key, name, heading, plural, primitive, repeatable, used_for, icon, hue, words, status_labels)
  select 'flying', 'Flying', 'Flying', 'things', primitive, repeatable, 'lists', 'AirplaneTilt', 'cycling', 'flying, planes, flights, aviation, plane spotting', status_labels from public.entity_types where key = 'transport'
  on conflict (key) do nothing;
update public.entity_types set shown_under_id = (select id from public.entity_types where key = 'flying'), hue = 'cycling' where key in ('airport', 'airline', 'plane_type');

-- One kind for whatever is ridden: a rail journey, a metro system, a steam railway.
update public.entity_types set name = 'Railway', plural = 'railways', icon = 'Train', hue = 'cycling', counted = 'ridden', status_labels = '{"logged":"Ridden","wishlisted":"Want to ride"}' where key = 'rail_journey';
-- And one for where trains stop, because "Landmark" would be wrong for Cockfosters.
insert into public.entity_types (key, name, plural, primitive, repeatable, shown_under_id, icon, hue, counted, words, status_labels)
  select 'station', 'Station', 'stations', 'place', true, id, 'Train', 'cycling', 'visited', 'stations, train stations, metro stations, tube', '{"logged":"Been here","wishlisted":"Want to go"}' from public.entity_types where key = 'transport'
  on conflict (key) do update set icon = excluded.icon, hue = excluded.hue;
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position)
  select t.id, f.key, 'button', f.n from public.entity_types t, unnest(array['date', 'photos', 'companions', 'note', 'visibility']) with ordinality f(key, n) where t.key = 'station' on conflict do nothing;
-- "Victoria line stations" can be followed by itself. A station has all its lines.
insert into public.category_facts (entity_type_id, key, own_name, many) select id, 'lines', '{} line stations', true from public.entity_types where key = 'station' on conflict do nothing;

-- Which themes. A list takes those of the category it stands under; the kinds have them too, for a list that says its own.
delete from public.entity_type_themes where entity_type_id in (select id from public.entity_types where key in ('transport', 'flying', 'rail_journey', 'airport', 'airline', 'plane_type', 'station'));
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t, public.themes h where h.key = 'transport' and t.key in ('transport', 'flying', 'rail_journey', 'airport', 'airline', 'plane_type', 'station');
-- Travellers look for this one as well, so it stands in both (Alex).
insert into public.list_themes (list_id, theme_id)
  select l.id, h.id from public.lists l, public.themes h where l.slug = 'great-rail-journeys' and l.owner_id is null and h.key in ('travel', 'transport') on conflict do nothing;

alter table public.lists drop constraint lists_tick_word_check, add constraint lists_tick_word_check
  check (tick_word in ('visited', 'seen', 'done', 'finished', 'read', 'tried', 'climbed', 'driven', 'spotted', 'flown', 'owned', 'played', 'ridden')) not valid;
alter table public.lists validate constraint lists_tick_word_check;

-- A newer hand-in keeps the name of a waiting list, so the name Alex chose is set here, unless it was changed by hand.
update public.list_drafts set name = 'London Tube stations' where status = 'waiting' and key = 'london_underground_stations' and name = 'London Underground stations';
