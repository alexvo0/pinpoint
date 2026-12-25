-- What people call a category or a list, so a search finds a list by what it is about: "movies" is Best Picture winners.
-- Comma between them; edited in the back-end (Categories, Lists). The app matches them itself (src/lib/list-words.ts).
set lock_timeout = '8s';

alter table public.entity_types add column words text;
comment on column public.entity_types.words is 'Other words for this category in a search, with commas: "museums, galleries, things to do". Its lists are found by them.';
alter table public.lists add column words text;
comment on column public.lists.words is 'Words this one list is found by, with commas, besides its name and those of its category.';

-- Only what is empty, so work done in the back-end stays.
update public.entity_types t set words = v.w from (values
  ('museum', 'museum, museums, gallery, galleries, art'),
  ('wonder', 'landmarks, attraction, attractions, sights, sightseeing, things to do, must see, places to visit'),
  ('restaurant', 'restaurants, dining, eat, eating, eating out, dinner, lunch'),
  ('mcdonalds', 'mcdonalds, mac, maccas, burger, burgers, fast food, restaurants'),
  ('film', 'films, movie, movies, cinema'),
  ('book', 'books, novel, novels, reading, fiction'),
  ('stadium', 'stadiums, football, soccer, grounds, football grounds'),
  ('race_track', 'race tracks, racetrack, racing, circuit, circuits, motorsport'),
  ('karting_track', 'kart, karts, go kart, go karting, racing'),
  ('car', 'cars, auto, autos, automobiles'),
  ('lego_set', 'bricks, building sets'),
  ('climb', 'climbs, cycling, bike, biking, cols, mountain passes, mountains'),
  ('festival', 'festivals, concerts, live music'),
  ('artist', 'artists, bands, singers, concerts, live music'),
  ('musical', 'musicals, theatre, theater, shows, broadway, west end'),
  ('national_park', 'national parks, parks, nature, nature reserves, hiking, safari'),
  ('airport', 'airports, flying, flights'),
  ('airline', 'airlines, flying, flights'),
  ('plane_type', 'planes, aircraft, airplanes, flying, boeing, airbus'),
  ('rail_journey', 'trains, rail, railway, railways'),
  ('city', 'cities, city trips'),
  ('country', 'countries, nations'),
  ('whs', 'unesco, heritage'),
  ('event', 'events')) v(k, w)
where t.key = v.k and t.words is null;

update public.lists l set words = v.w from (values
  ('formula-1-circuits', 'f1, formula 1, formula one, grand prix'),
  ('best-picture-winners', 'oscar, oscars, academy award, academy awards'),
  ('wonders-of-the-world', '7 wonders, seven wonders'),
  ('michelin-three-star-restaurants', 'michelin star, michelin stars, fine dining'),
  ('the-world-s-50-best-restaurants', 'fine dining'),
  ('the-modern-season', 'social season, wimbledon, tennis, golf, ascot, horse racing'),
  ('endurance-races', 'le mans, 24 hours'),
  ('capital-cities', 'capitals')) v(k, w)
where l.slug = v.k and l.is_official and l.words is null;

-- The back-end reads and writes them like the other words of a category or list.

-- How many people follow a part of a list by itself ("Ferrari cars"), so that it can stand among the popular lists. Numbers only, never who.
create function public.part_follower_counts(p_list_ids bigint[]) returns table (list_id bigint, part_id bigint, followers bigint)
language sql stable security definer set search_path = '' as $$
  select c.list_id, c.part_id, count(*) from public.list_part_choices c where c.shown and c.list_id = any (p_list_ids) group by 1, 2
$$;
revoke execute on function public.part_follower_counts(bigint[]) from public;
grant execute on function public.part_follower_counts(bigint[]) to anon, authenticated, service_role;

do $$
declare d text; a text; b text; f text;
begin
  for f, a, b in values
    ('public.category_fields(integer)', '''counted'', t.counted,', '''counted'', t.counted, ''words'', t.words,'),
    ('public.write_category_fields(integer,jsonb)', 'elsif k = ''icon'' then', 'elsif k = ''words'' then update public.entity_types set words = left(s, 300) where id = p_id;
    elsif k = ''icon'' then'),
    ('public.admin_save_category(text,jsonb)', 'when ''logged'' then', 'when ''words'' then ''words to find it by'' when ''logged'' then'),
    ('public.admin_save_list(bigint,jsonb)', '''follow_mode'', ''follow_parts'')) then', '''follow_mode'', ''follow_parts'', ''words'')) then'),
    ('public.admin_save_list(bigint,jsonb)', 'follow_mode = case when v_changed', 'words = case when v_changed ? ''words'' then left(nullif(trim(v_changed ->> ''words''), ''''), 300) else words end,
    follow_mode = case when v_changed'),
    ('public.admin_list(bigint,text,text,integer,integer)', '''description'', l.description,', '''description'', l.description, ''words'', l.words,'),
    -- Explore hands them to the app, and says of which lists nothing has a spot on the map.
    ('public.explore_lists()', '''type'', t.key,', '''words'', l.words,
        -- Whether parts of it can be followed: "all", or only these kinds. Left out when it is followed whole.
        ''parts'', case when l.is_official and public.list_follow_mode(l.id) <> ''whole'' then coalesce(to_jsonb(l.follow_parts), ''"all"'') end,
        ''flat'', nullif(t.key is distinct from ''country'' and not exists (
          select 1 from public.list_members m where m.list_id = l.id and not m.excluded and m.lat is not null offset 0), false),
        ''type'', t.key,'),
    ('public.explore_lists()', '''lists'', coalesce((', '''words'', (select jsonb_object_agg(x.key, x.words) from public.entity_types x where x.words is not null and x.merged_into_id is null),
    -- Parts by type ("Ferrari cars"), so a search and a theme show them as lists: list, part, name, own name, fact, how many, may be followed.
    ''types'', (select jsonb_agg(jsonb_build_array(l.id, t.id, t.name, coalesce(t.own_name, replace(f.own_name, ''{}'', t.name)), t.key || '':'' || t.value, n.members,
        n.members >= 10 and (f.follow_only is null or t.value = any (f.follow_only)) and public.list_follow_mode(l.id) <> ''whole'') order by n.members desc, t.id)
      from public.list_place_counts n join public.category_types t on t.id = n.place_id
      join public.category_facts f on f.entity_type_id = t.entity_type_id and f.key = t.key
      join l on l.id = n.list_id and l.is_official and l.city_id is null
      join public.list_sizes z on z.list_id = l.id and n.members < z.members where n.members >= 3 and n.place_id >= 1000000000000),
    -- The parts of our lists that most people follow: list, part, name, flag, fact, own name, how many things, followers.
    ''followed'', (select jsonb_agg(jsonb_build_array(x.list_id, x.part_id, p.name, p.code, p.fact, p.own, n.members, x.followers) order by x.followers desc, x.list_id, x.part_id)
      from (select y.* from public.part_follower_counts(array(select l.id from l where l.is_official)) y order by y.followers desc, y.list_id, y.part_id limit 60) x
      join public.list_place_counts n on n.list_id = x.list_id and n.place_id = x.part_id
      cross join lateral (select v.name, v.code, v.fact, v.own from public.part_names v where v.id = x.part_id offset 0) p),
    ''lists'', coalesce((')
  loop
    d := pg_get_functiondef(f::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed', f; end if;
    execute replace(d, a, b);
  end loop;
end $$;
