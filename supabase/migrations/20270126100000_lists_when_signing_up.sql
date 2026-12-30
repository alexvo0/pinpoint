-- The order of the lists somebody can pick from in the first minutes, per theme, set in the back-end (Alex, 30 Dec 2026).
-- The app shows one list per category first (firstLists() in src/lib/start-order.ts); a list that is not in here stands at the bottom.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.themes add column start_lists bigint[] not null default '{}';
comment on column public.themes.start_lists is 'Lists of ours in the order the first minutes offer them, set in the back-end. A list that is not in it comes after these.';

-- A first order. Only the back-end changes it from here on.
update public.themes t set start_lists = array(
  select l.id from unnest(x.slugs) with ordinality y(slug, place) join public.lists l on l.slug = y.slug and l.is_official and l.owner_id is null and l.city_id is null order by y.place)
from (values
  ('travel', array['countries-of-the-world', 'unesco-world-heritage-sites', 'cities', 'national-parks', 'theme-parks', 'castles-and-palaces', 'wonders-of-the-world', 'zoos-and-aquariums', 'cathedrals', 'great-rail-journeys', 'long-distance-walks', 'capital-cities', 'us-states', 'eu-countries', 'mountains', 'seven-summits', 'disney-parks', 'new-7-wonders-of-nature', 'munros', 'continents']),
  ('sports', array['football-venues', 'formula-1-circuits', 'runs', 'tennis-tournaments', 'ski-resorts', 'cycling-climbs', 'cricket-venues', 'rugby-venues', 'long-distance-walks', 'major-golf-courses', 'triathlons', 'open-water-swims', 'basketball-venues', 'american-football-venues', 'horse-racecourses', 'hyrox', 'world-marathon-majors', 'grand-slams', 'english-league-grounds', 'mountains', 'sportives', 'race-tracks', 'karting-tracks']),
  ('food', array['mcdonalds', 'michelin-three-star-restaurants', 'the-world-s-50-best-restaurants']),
  ('films', array['films', 'series', 'best-picture-winners', 'james-bond-films', 'palme-d-or-winners']),
  ('music', array['concerts', 'music-festivals', 'concert-venues']),
  ('culture', array['museums', 'musicals', 'castles-and-palaces', 'cathedrals', 'theatres', 'plays', 'best-known-musicals', 'broadway-theatres']),
  ('books', array['books', 'booker-prize-winners', 'pulitzer-prize-for-fiction-winners', 'womens-prize-for-fiction-winners', 'international-booker-prize-winners']),
  ('games', array['lego-sets', 'video-games', 'spiel-des-jahres-winners']),
  ('cars', array['cars', 'formula-1-circuits', 'race-tracks', 'current-f1-circuits', 'endurance-races']),
  ('nature', array['national-parks', 'long-distance-walks', 'mountains', 'birds', 'volcanoes', 'waterfalls', 'constellations', 'the-big-five', 'new-7-wonders-of-nature', 'munros', 'uk-garden-birds']),
  ('transport', array['airports', 'great-rail-journeys', 'airlines', 'metro-systems', 'plane-types', 'london-tube-stations'])
) x(key, slugs) where t.key = x.key;

select pg_temp.put_in('public.explore_lists()', $a$jsonb_build_object('id', t.id, 'key', t.key, 'name', t.name)$a$, $a$jsonb_build_object('id', t.id, 'key', t.key, 'name', t.name, 'start', t.start_lists)$a$);

-- Every theme with the lists somebody can pick there: those with a place first and in order, then the most followed ones.
create function public.admin_start_lists() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (with l as materialized (
      select l.id, l.name, l.icon, l.hue, l.part_of_id, y.key as type, coalesce((select g.key from public.entity_types g where g.id = l.category_id), u.key, y.key) as category
      from public.lists l left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types y on y.id = c.entity_type_id left join public.entity_types u on u.id = y.shown_under_id
      where l.is_official and l.visibility = 'public' and l.derived_from_entity_id is null and l.city_id is null and not coalesce(l.quiet, false)),
    f as materialized (select x.list_id, x.followers from public.list_follower_counts(array(select id from l)) x)
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'key', t.key, 'name', t.name, 'lists', (
        select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'type', l.type, 'category', l.category, 'icon', l.icon, 'hue', l.hue, 'followers', coalesce(f.followers, 0), 'placed', l.id = any (t.start_lists))
          order by array_position(t.start_lists, l.id) nulls last, l.part_of_id is not null, coalesce(f.followers, 0) desc, l.name, l.id), '[]')
        from public.list_browse_themes b join l on l.id = b.list_id left join f on f.list_id = l.id where b.theme_id = t.id)) order by t.position), '[]')
    from public.themes t where exists (select 1 from public.list_browse_themes b join l on l.id = b.list_id where b.theme_id = t.id));
end $$;

create function public.admin_save_start_lists(p_theme int, p_ids bigint[]) returns bigint language plpgsql security definer set search_path = '' as $$
declare t public.themes;
begin
  perform public.require_admin();
  select * into t from public.themes where id = p_theme for update;
  if t.id is null then raise exception 'Pick a theme'; end if;
  p_ids := coalesce(p_ids, '{}');
  if cardinality(p_ids) > 500 or array_position(p_ids, null) is not null or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.lists l where l.id = x and l.is_official and l.derived_from_entity_id is null)) then
    raise exception 'Pick lists of ours';
  end if;
  if t.start_lists = p_ids then return null; end if;
  update public.themes set start_lists = p_ids where id = t.id;
  return public.note_edit('start_lists', null, null, t.name || ' when signing up',
    (select string_agg(l.name, ', ' order by x.n) from unnest(p_ids) with ordinality x(id, n) join public.lists l on l.id = x.id where x.n <= 6), jsonb_build_object('theme', t.id, 'ids', to_jsonb(t.start_lists)));
end $$;

select pg_temp.put_in('public.admin_undo(bigint)', $a$when h.action = 'popular' then n.action = 'popular'$a$, $a$when h.action = 'popular' then n.action = 'popular'
        when h.action = 'start_lists' then n.action = 'start_lists' and n.before -> 'theme' = b -> 'theme'$a$);
select pg_temp.put_in('public.admin_undo(bigint)', $a$elsif h.action = 'keep_both' then$a$, $a$elsif h.action = 'start_lists' then
    update public.themes set start_lists = array(select x::bigint from jsonb_array_elements_text(b -> 'ids') with ordinality y(x, n) order by n) where id = (b ->> 'theme')::int;
  elsif h.action = 'keep_both' then$a$);

revoke execute on function public.admin_start_lists(), public.admin_save_start_lists(int, bigint[]) from public, anon, authenticated;
grant execute on function public.admin_start_lists(), public.admin_save_start_lists(int, bigint[]) to authenticated;
