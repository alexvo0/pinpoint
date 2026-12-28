-- The profile, finished (Alex, 28 Dec 2026): a map of where somebody has been as an extra, pins as a part like the others,
-- a ready choice of pins offered once, old usernames that keep working, and your own page as others see it.

alter table public.profile_layouts drop constraint profile_layouts_parts_check;
-- Pins stood on every profile and were no part yet, so whoever arranged theirs keeps them on top.
update public.profile_layouts set parts = array['pins'] || parts where parts is not null and not 'pins' = any (parts);
alter table public.profile_layouts
  add constraint profile_layouts_parts_check check (parts <@ array['pins', 'lists', 'map', 'later', 'diary'] and cardinality(parts) <= 5),
  add column map_for text not null default 'friends' check (map_for in ('private', 'friends', 'public')),
  add column pins_asked boolean not null default false;
comment on column public.profile_layouts.map_for is 'Who sees the map of where somebody has been. It only shows when map is one of the parts.';
comment on column public.profile_layouts.pins_asked is 'The ready choice of pins was offered. It comes once.';

-- Whose name this is, or was. A name in use goes before one somebody left behind.
create function public.person_called(p_username text) returns uuid
language sql stable security definer set search_path to '' as $$
  select coalesce((select id from public.profiles where lower(username) = lower(p_username)),
                  (select user_id from public.old_usernames where username = lower(p_username)))
$$;
revoke all on function public.person_called(text) from public, anon, authenticated;
grant execute on function public.person_called(text) to service_role;

-- Our list of countries: what the map of a person colours.
create function public.countries_list() returns bigint
language sql stable security definer set search_path to '' as $$
  select l.id from public.lists l
  join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
  where t.key = 'country' and l.owner_id is null and l.left_at is null and l.visibility = 'public' and not l.yours_first
  order by l.id limit 1
$$;
revoke all on function public.countries_list() from public, anon;
grant execute on function public.countries_list() to authenticated, service_role;

-- Your own map: every country you ticked, also through a private log, because only you get this.
create function public.my_been() returns jsonb
language sql stable set search_path to '' as $$
  with reached as materialized (select entity_id from public.my_reached_entities()),
  here as (
    select e.natural_key as code from reached r
    join public.list_members m on m.entity_id = r.entity_id and m.list_id = public.countries_list() and not m.excluded
    join public.entities e on e.id = r.entity_id
    where not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = m.list_id and x.entity_id = m.entity_id)
  )
  select jsonb_build_object('codes', coalesce((select jsonb_agg(code order by code) from here), '[]'::jsonb),
    'cities', (select count(*) from reached r join public.entities e on e.id = r.entity_id join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'),
    'slug', (select slug from public.lists where id = public.countries_list()))
$$;
revoke all on function public.my_been() from public, anon;
grant execute on function public.my_been() to authenticated, service_role;

drop function public.profile_page(text);
CREATE OR REPLACE FUNCTION public.profile_page(p_username text, p_as text default null)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with who as (
    select p.id, p.username, p.display_name, p.bio, p.avatar_url, s.state, pl.parts, (p.show_lists or s.state = 'friends') and 'lists' = any (pl.parts) as open,
           case when s.state = 'friends' then pl.map_for in ('friends', 'public') else pl.map_for = 'public' end and 'map' = any (pl.parts) as map
    from public.profiles p
    -- p_as: 'public' is what everybody sees, whoever asks; 'friends' is only for your own page, to see what a friend sees.
    cross join lateral (select case when p_as = 'public' then 'none' when p_as = 'friends' and p.id = (select auth.uid()) then 'friends'
                                    else public.friend_state((select auth.uid()), p.id) end as state) s
    cross join lateral (select coalesce((select x.parts from public.profile_layouts x where x.user_id = p.id), '{pins,lists,later,diary}') as parts,
                               coalesce((select x.map_for from public.profile_layouts x where x.user_id = p.id), 'friends') as map_for) pl
    where p.id = public.person_called(p_username) and (p.profile_public or s.state = 'friends')
  ),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from who join public.logs l on l.user_id = who.id and l.status = 'logged' and l.visibility <> 'private'
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    -- A draft is a thing others can't see yet, so it doesn't count for them either.
    join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and (e.status <> 'draft' or who.state = 'friends' and public.on_friends_list(e.id, who.id))
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from (select entity_id from mine
      union
      select k.entity_id from who join public.log_reach k on k.user_id = who.id and k.linked and k.status = 'logged' and k.visibility <> 'private'
      join public.entities e on e.id = k.entity_id and (e.status <> 'draft' or who.state = 'friends' and public.on_friends_list(e.id, who.id))) x
    join public.containment_closure cc on cc.descendant_id = x.entity_id
  ),
  followed as (
    select l.id, l.name, l.slug, l.icon, l.hue, t.key as category, array_position(pl.lists, l.id) as place, f.position, f.followed_at, case when 'pins' = any (who.parts) then s.pin_position end as pin_position, f.whole, coalesce(s.show_total, l.show_total) as show_total, l.owner_id is not distinct from who.id as made, f.way, coalesce(f.way, l.tick_word) as word,
      case when not f.whole then array(select c.part_id from public.list_part_choices c where c.user_id = who.id and c.list_id = l.id and c.shown) end as parts
    from who
    join public.list_follows f on f.user_id = who.id
    left join public.profile_layouts pl on pl.user_id = who.id
    join public.lists l on l.id = f.list_id and (l.visibility = 'public' or l.for_friends and l.owner_id = who.id and l.taken_down_at is null and who.state = 'friends')
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.open or f.pin_position is not null
    order by f.pin_position nulls last, f.place nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where (r.entity_id is not null and sh.way is distinct from 'driven' or w.entity_id is not null) and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
      and (sh.whole or exists (select 1 from public.list_member_places mp
                               where mp.list_id = sh.id and mp.entity_id = lm.entity_id and mp.place_id = any (sh.parts)))
    left join reached r on r.entity_id = lm.entity_id
    left join (select y.way, t.entity_id from (select distinct way from shown where way is not null) y cross join lateral public.way_things((select id from who), y.way) t) w
      on w.way = sh.way and w.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    group by sh.id
  ),
  been as (
    select e.natural_key as code from who
    join public.list_members m on who.map and m.list_id = public.countries_list() and not m.excluded
    join reached r on r.entity_id = m.entity_id
    join public.entities e on e.id = m.entity_id
    where not exists (select 1 from public.list_tick_exceptions x where x.user_id = who.id and x.list_id = m.list_id and x.entity_id = m.entity_id)
  )
  select jsonb_build_object(
    'username', who.username, 'name', who.display_name, 'bio', who.bio, 'avatar', who.avatar_url, 'open', who.open, 'state', who.state,
    'place', (
      select jsonb_build_object('city', city.canonical_name, 'country', land.canonical_name, 'code', land.natural_key)
      from public.profile_places x
      left join public.entities city on city.id = x.city_id
      left join public.entities land on land.id = x.country_id
      where x.user_id = who.id and (x.city_id is not null or x.country_id is not null)
        and (x.audience = 'public' or (x.audience = 'friends' and who.state = 'friends'))),
    'friends', (select count(*) from public.friendships f where f.status = 'friends' and who.id in (f.asker, f.asked)),
    'things', (select count(*) from mine),
    -- Only pins on lists that show, so a hidden or private list never gives itself away.
    'pin_order', coalesce((select jsonb_agg(k.pin order by k.nr) from public.profile_layouts pl, unnest(pl.pins) with ordinality k(pin, nr)
      where pl.user_id = who.id and exists (select 1 from followed f where f.id::text = split_part(k.pin, ':', 1))), '[]'::jsonb),
    'parts', array(select k.part from unnest(who.parts) with ordinality k(part, nr) where k.part in ('pins', 'lists', 'map') order by k.nr),
    -- The countries on the map and how many cities, only when the map is on and meant for who looks.
    'been', case when who.map then jsonb_build_object('codes', coalesce((select jsonb_agg(b.code order by b.code) from been b), '[]'::jsonb),
      'cities', (select count(*) from reached r join public.entities e on e.id = r.entity_id join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'),
      'slug', (select l.slug from public.lists l where l.id = public.countries_list())) end,
    'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'icon', sh.icon, 'hue', sh.hue, 'word', sh.word, 'pin', sh.pin_position, 'show_total', sh.show_total, 'made', sh.made, 'parts', (select jsonb_agg(e.name order by e.name) from public.part_names e where e.id = any (sh.parts)),
        'own', case when cardinality(sh.parts) = 1 then (select e.own from public.part_names e where e.id = sh.parts[1]) end,
        'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', p_as is null and exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.place nulls last, sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id), '[]'::jsonb))
  from who
$function$;
revoke all on function public.profile_page(text, text) from public;
grant execute on function public.profile_page(text, text) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.profile_facts(p_username text, p_as_others boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with who as (
    select p.id, p.id is not distinct from (select auth.uid()) and not p_as_others as mine
    from public.profiles p
    where p.id = public.person_called(p_username)
      and (p.profile_public or p.id = (select auth.uid()) or public.friend_state((select auth.uid()), p.id) = 'friends')
  ),
  pin as materialized (
    select f.list_id, f.fact, f.pinned_at, l.name, l.slug, l.icon, l.hue, t.key as category, who.id as user_id, who.mine
    from who cross join lateral public.live_fact_pins(who.id) f
    join public.lists l on l.id = f.list_id and (l.visibility = 'public' or who.mine)
      and (who.mine or 'pins' = any (coalesce((select x.parts from public.profile_layouts x where x.user_id = who.id), '{pins}')))
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    order by f.pinned_at limit 8
  ),
  raw as materialized (
    select x.list_id, public.facts_of(x.user_id, x.list_id, null, not x.mine, false) as j
    from (select distinct list_id, user_id, mine from pin) x
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.list_id::text, 'name', p.name, 'slug', p.slug, 'category', p.category, 'icon', p.icon, 'hue', p.hue, 'fact', p.fact,
    'raw', jsonb_build_object('done', r.j -> 'done', 'places', '{}'::jsonb, 'nums', '{}'::jsonb, 'groups', '{}'::jsonb) || case
      when p.fact in ('countries', 'cities', 'continents') then jsonb_build_object('places',
        (select coalesce(jsonb_object_agg(k, jsonb_build_object('n', v -> 'n')), '{}') from jsonb_each(r.j -> 'places') e(k, v)
         where k = case p.fact when 'countries' then 'country' when 'cities' then 'city' else 'continent' end))
      when p.fact = 'city' then jsonb_build_object('places', jsonb_strip_nulls(jsonb_build_object('city', r.j -> 'places' -> 'city')))
      when p.fact in ('makes', 'make', 'author') then jsonb_build_object('groups',
        jsonb_strip_nulls(jsonb_build_object(case p.fact when 'author' then 'author' else 'make' end, r.j -> 'groups' -> case p.fact when 'author' then 'author' else 'make' end)))
      when p.fact in ('far', 'decade', 'rated', 'visits') then jsonb_build_object(p.fact, r.j -> p.fact)
      when p.fact in ('first', 'best_year') then jsonb_build_object(p.fact, r.j -> p.fact, 'dated', r.j -> 'dated')
      else jsonb_build_object('nums', (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(r.j -> 'nums') e(k, v)
        where k = any (case p.fact when 'capacity' then array['capacity'] when 'height' then array['height_m'] when 'first_year' then array['first_year']
          when 'inscribed' then array['dateInscribed'] when 'oldest_set' then array['pieces', 'year']
          when 'pieces' then array['pieces'] when 'biggest' then array['pieces'] else array['length_km'] end)))
      end) order by p.pinned_at, p.fact), '[]'::jsonb)
  from pin p join raw r on r.list_id = p.list_id
$function$;

CREATE OR REPLACE FUNCTION public.maker_page(p_username text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with f as (select * from public.profiles where id = public.person_called(p_username) and creator and profile_public and coalesce(avatar_url, '') <> '' and nullif(trim(bio), '') is not null),
  l as materialized (select x.*, public.shows_visual(x.*::public.lists) as large, coalesce((select z.members from public.list_sizes z where z.list_id = x.id), 0) as things from f cross join lateral public.maker_lists(f.id) x)
  select jsonb_build_object('username', f.username, 'name', coalesce(nullif(f.display_name, ''), f.username), 'bio', f.bio, 'avatar', f.avatar_url, 'instagram', f.instagram, 'website', f.website,
    'lists', (select jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'path', '/' || f.username || '/l/' || l.address, 'category', public.list_category(l.id), 'icon', l.icon, 'hue', l.hue, 'things', l.things, 'paid', l.paid,
        'cover', case when l.large then coalesce((select p.storage_path from public.list_photos p where p.id = l.cover_id), (select p.storage_path from public.list_photos p where p.list_id = l.id order by p.id limit 1)) end)
      order by l.large desc, (select count(*) from public.list_follows w where w.list_id = l.id) desc, l.id desc) from (select * from l order by large desc, id desc limit 100) l))
  from f where (select count(*) from l where large) >= 2;
$function$;
