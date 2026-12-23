set lock_timeout = '8s';
-- Lists for the city you are in, and the city you live in (Alex, 23 Dec 2026).

-- 1. A list about one city, such as "Top museums in Amsterdam". Explore puts it on top for people who are there.
alter table public.lists add column city_id bigint references public.entities(id) on delete set null;
comment on column public.lists.city_id is 'The city that the whole list is about. Empty for every other list, also when all of it happens to be in one city.';
create index lists_city_idx on public.lists (city_id) where city_id is not null;

-- The first eight. They stay out of sight until the import fills them: Explore leaves out empty lists.
with s(key, name, type, city) as (values
  ('attractions_amsterdam', 'Top attractions in Amsterdam', 'wonder', 'Q727'),
  ('museums_amsterdam',     'Top museums in Amsterdam',     'museum', 'Q727'),
  ('attractions_london',    'Top attractions in London',    'wonder', 'Q84'),
  ('museums_london',        'Top museums in London',        'museum', 'Q84'),
  ('attractions_cape_town', 'Top attractions in Cape Town', 'wonder', 'Q5465'),
  ('museums_cape_town',     'Top museums in Cape Town',     'museum', 'Q5465'),
  ('attractions_brussels',  'Top attractions in Brussels',  'wonder', 'Q239'),
  ('museums_brussels',      'Top museums in Brussels',      'museum', 'Q239')
), made as (
  insert into public.catalogues (key, name, entity_type_id, size_class)
  select s.key, s.name, t.id, 'finite' from s join public.entity_types t on t.key = s.type
  on conflict (key) do nothing
  returning id, key
)
insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, default_order, city_id)
select made.id, s.name, public.slugify(s.name), 'manual', true, 'public', 'rank', e.id
from s join made on made.key = s.key
left join public.entities e on e.source = 'wikidata' and e.natural_key = s.city;

update public.lists l set city_id = e.id
from public.catalogues c, public.entities e
where c.id = l.catalogue_id and c.key = 'london_museums' and l.is_official and e.source = 'wikidata' and e.natural_key = 'Q84';

-- 2. The city for a spot on the map: one with lists of its own within 20 km, else the one where our lists have most.
-- The spot is used for this answer only and never stored. Definer, because the row rule on entities is slow here.
create function public.city_near(p_lat double precision, p_lng double precision) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id::text, 'name', e.canonical_name)
  from public.entities e
  join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
  cross join lateral (select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g) spot
  left join lateral (
    select sum(c.members) as n from public.list_place_counts c
    join public.lists l on l.id = c.list_id and l.is_official and l.derived_from_entity_id is null
    where c.place_id = e.id
  ) here on true
  where p_lat between -90 and 90 and p_lng between -180 and 180
    and e.status = 'active' and extensions.st_dwithin(e.geog, spot.g, 20000)
  order by exists (select 1 from public.lists l where l.city_id = e.id and l.is_official) desc, here.n desc nulls last,
           extensions.st_distance(e.geog, spot.g)
  limit 1
$$;
revoke all on function public.city_near(double precision, double precision) from public;
grant execute on function public.city_near(double precision, double precision) to anon, authenticated;

-- Pinpoint's lists with something in this city, and how much. Not the city's own lists: those are read by lists.city_id.
create function public.lists_in_city(p_city bigint) returns table(list_id bigint, members integer)
language sql stable set search_path = '' as $$
  select c.list_id, c.members
  from public.list_place_counts c
  join public.lists l on l.id = c.list_id
  where c.place_id = p_city and c.members > 0 and l.is_official and l.derived_from_entity_id is null and l.city_id is null
  order by c.members desc, c.list_id
$$;
revoke all on function public.lists_in_city(bigint) from public;
grant execute on function public.lists_in_city(bigint) to anon, authenticated;

-- 3. Where somebody lives. A table of its own, because the row of a public profile can be read by everyone.
create table public.profile_places (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  country_id bigint references public.entities(id) on delete set null,
  city_id bigint references public.entities(id) on delete set null,
  audience text not null default 'friends' check (audience in ('private', 'friends', 'public')),
  not_here bigint[] not null default '{}',
  updated_at timestamptz not null default now()
);
comment on table public.profile_places is 'The country and city a person chose to show, and who sees them. Others get them through profile_page() only.';
comment on column public.profile_places.not_here is 'Cities the app asked about ("Do you live in ...?") and got a no for.';
create index profile_places_country_idx on public.profile_places (country_id);
create index profile_places_city_idx on public.profile_places (city_id);
alter table public.profile_places enable row level security;
create policy "own place" on public.profile_places for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.profile_places from anon, authenticated;
grant select on public.profile_places to authenticated;

-- The country a city is in, as an id.
create function public.country_of(p_city bigint) returns bigint
language sql stable set search_path = '' as $$
  select c.id from public.containment_closure cc
  join public.entities c on c.id = cc.ancestor_id
  join public.entity_types t on t.id = c.entity_type_id and t.key in ('country', 'territory')
  where cc.descendant_id = p_city and cc.kind = 'geographic'
  order by cc.depth, c.id limit 1
$$;
revoke all on function public.country_of(bigint) from public, anon, authenticated;

-- A city (its country comes along), only a country, or nothing. No audience leaves that choice as it is.
create function public.my_set_place(p_place bigint, p_audience text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_type text; v_city bigint; v_country bigint;
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  if p_audience is not null and p_audience not in ('private', 'friends', 'public') then raise exception 'Unknown choice'; end if;
  if p_place is not null then
    select t.key into v_type from public.entities e join public.entity_types t on t.id = e.entity_type_id
      where e.id = p_place and e.status = 'active';
    if v_type = 'city' then v_city := p_place; v_country := public.country_of(p_place);
    elsif v_type in ('country', 'territory') then v_country := p_place;
    else raise exception 'Pick a city or a country'; end if;
  end if;
  insert into public.profile_places as x (user_id, country_id, city_id, audience)
    values (v_me, v_country, v_city, coalesce(p_audience, 'friends'))
  on conflict (user_id) do update
    set country_id = v_country, city_id = v_city, audience = coalesce(p_audience, x.audience), updated_at = now();
end $$;
revoke all on function public.my_set_place(bigint, text) from public, anon;
grant execute on function public.my_set_place(bigint, text) to authenticated;

-- "Do you live in Amsterdam?" No: never ask about it again.
create function public.my_not_here(p_city bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid());
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  insert into public.profile_places as x (user_id, not_here) values (v_me, array[p_city])
  on conflict (user_id) do update set not_here = (array(select distinct unnest(x.not_here || p_city)))[1:20], updated_at = now();
end $$;
revoke all on function public.my_not_here(bigint) from public, anon;
grant execute on function public.my_not_here(bigint) to authenticated;

-- The city to ask about: where you ticked most, from five things. Nothing once you have a place, or said no twice.
create function public.my_city_guess() returns jsonb
language sql stable set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from public.logs l left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select id from me) and l.status = 'logged'
  )
  select jsonb_build_object('id', c.id::text, 'name', c.canonical_name)
  from mine
  join public.containment_closure cc on cc.descendant_id = mine.entity_id and cc.kind = 'geographic' and cc.depth > 0
  join public.entities c on c.id = cc.ancestor_id
  join public.entity_types t on t.id = c.entity_type_id and t.key = 'city'
  left join public.profile_places p on p.user_id = (select id from me)
  where p.country_id is null and p.city_id is null and coalesce(cardinality(p.not_here), 0) < 2
    and not c.id = any (coalesce(p.not_here, '{}'))
  group by c.id, c.canonical_name
  having count(distinct mine.entity_id) >= 5
  order by count(distinct mine.entity_id) desc, c.id
  limit 1
$$;
revoke all on function public.my_city_guess() from public, anon;
grant execute on function public.my_city_guess() to authenticated;

-- 4. The same as before, plus where somebody lives, for the people they chose.
create or replace function public.profile_page(p_username text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with who as (
    select p.id, p.username, p.display_name, p.bio, p.avatar_url, s.state, p.show_lists or s.state = 'friends' as open
    from public.profiles p, lateral (select public.friend_state((select auth.uid()), p.id) as state) s
    where lower(p.username) = lower(p_username) and (p.profile_public or s.state = 'friends')
  ),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from who join public.logs l on l.user_id = who.id and l.status = 'logged' and l.visibility <> 'private'
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    -- A draft is a thing others can't see yet, so it doesn't count for them either.
    join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and e.status <> 'draft'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from mine join public.containment_closure cc on cc.descendant_id = mine.entity_id
  ),
  followed as (
    select l.id, l.name, l.slug, l.icon, l.hue, t.key as category, f.position, f.followed_at, s.pin_position
    from who
    join public.list_follows f on f.user_id = who.id
    join public.lists l on l.id = f.list_id and l.visibility = 'public'
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.open or f.pin_position is not null
    order by f.pin_position nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where r.entity_id is not null and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
    left join reached r on r.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    group by sh.id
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
    'things', (select count(*) from mine), 'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'icon', sh.icon, 'hue', sh.hue, 'pin', sh.pin_position,
        'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id), '[]'::jsonb))
  from who
$$;

