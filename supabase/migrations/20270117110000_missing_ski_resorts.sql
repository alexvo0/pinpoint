-- A ski resort that is missing can be added, like a McDonald's or a museum (Alex, 29 Dec 2026: "I then try add Kirchberg as ski resort but it doesn't even allow me").
-- On the other lists about a sort of place too, as Alex chose the same evening. Not where somebody else decides what is on it.
update public.lists set takes_missing = true where slug in ('ski-resorts', 'cycling-climbs', 'long-distance-walks', 'music-festivals', 'horse-racecourses', 'tennis-tournaments', 'endurance-races',
  'great-rail-journeys', 'american-football-venues', 'baseball-venues', 'cricket-venues', 'ice-hockey-venues', 'cities') and owner_id is null and left_at is null;

-- A resort is a place of its own: skiing in Kirchberg is not a visit to Kitzbühel, six kilometres on. So only a city that was
-- named with it counts, never the city of the nearest one on the list. The same for whatever lies outside a town, and a city is in no other. Changed inside the function as it is now.
do $$
declare f regprocedure := 'public.city_for_new(bigint,bigint,text)'::regprocedure; d text := pg_get_functiondef(f); a text := 'where e.id = p_id and e.geog is not null)';
  b text := 'from me cross join lateral (';
begin
  if strpos(d, a) = 0 or strpos(d, b) = 0 then raise exception 'city_for_new has changed'; end if;
  execute replace(d, b, 'from (select me.geog from me where not exists (select 1 from public.entities s join public.entity_types st on st.id = s.entity_type_id where s.id = p_id and st.key in (''ski_resort'', ''city'', ''climb'', ''walk'', ''rail_journey'', ''national_park'', ''festival''))) me cross join lateral (');
end $$;

-- A city comes in one at a time, from its name on the map. A file with names we don't know makes none: often it is a typing mistake.
do $$
declare f regprocedure := 'public.takes_new(bigint)'::regprocedure; d text := pg_get_functiondef(f); a text := 'and l.yours_first and (';
begin
  if strpos(d, a) = 0 then raise exception 'takes_new has changed'; end if;
  execute replace(d, a, 'and l.yours_first and t.key <> ''city'' and (');
end $$;
