-- Own lists, round three (Alex's choices of 22 Dec 2026): a link that works without an account, people who add things
-- with you, places from the map or by address, and lists brought in from a file.

set lock_timeout = '5s';

-- Links and the people who came in through one ----------------------------------------------------
-- A list stays private: whoever has the link reads it through shared_list(), and after joining they are in list_people.
create table public.list_links (
  list_id bigint not null references public.lists(id) on delete cascade,
  kind text not null check (kind in ('look', 'add')),
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  primary key (list_id, kind)
);
comment on table public.list_links is 'Secret links to a list. look: read it without an account. add: also put things on it. Never readable from the app: my_list_links() and shared_list().';
create table public.list_people (
  list_id bigint not null references public.lists(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  can_add boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (list_id, user_id)
);
comment on table public.list_people is 'People who joined a list through its link, besides the maker. They see it while it is private; can_add: they put things on it.';
create index list_people_user_idx on public.list_people (user_id);
create table public.list_added (
  list_id bigint not null references public.lists(id) on delete cascade,
  entity_id bigint not null references public.entities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (list_id, entity_id)
);
comment on table public.list_added is 'Who, other than the maker, put a thing on a list. Only for the people on that list, through my_own_list().';
create index list_added_entity_idx on public.list_added (entity_id);
create index list_added_user_idx on public.list_added (user_id);
alter table public.list_links enable row level security;
alter table public.list_people enable row level security;
alter table public.list_added enable row level security;
revoke all on public.list_links, public.list_people, public.list_added from anon, authenticated;
grant select on public.list_people to authenticated;
create policy "own places on lists" on public.list_people for select to authenticated using (user_id = (select auth.uid()));

-- Functions, because the policies would otherwise read each other.
create function public.i_joined(p_list bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.list_people where list_id = p_list and user_id = auth.uid());
$$;
-- A hidden thing on a list you share: the others on that list see it too.
create function public.shared_draft(p_entity bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.list_members m join public.lists l on l.id = m.list_id
    where m.entity_id = p_entity and not m.excluded and (l.owner_id = auth.uid()
      or l.taken_down_at is null and exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = auth.uid())));
$$;
-- NULLIF instead of <> : the database may not look at its statistics for <> here, and then guesses far too few rows.
drop policy "lists readable" on public.lists;
create policy "lists readable" on public.lists for select to anon, authenticated
  using (nullif(visibility, 'private') is not null or owner_id = (select auth.uid()) or (left_at is not null and public.i_follow(id))
    or (owner_id is not null and taken_down_at is null and public.i_joined(id)));
drop policy "entities are public" on public.entities;
create policy "entities are public" on public.entities for select to anon, authenticated
  using (nullif(status, 'draft') is not null or created_by = (select auth.uid()) or public.shared_draft(id));

alter table public.notices drop constraint notices_kind_check,
  add constraint notices_kind_check check (kind in ('approved', 'declined', 'taken_down', 'followers', 'suggested', 'joined'));
create unique index notices_joined_once on public.notices (list_id) where kind = 'joined' and seen_at is null;

create function public.my_list_links(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'look', (select code from public.list_links where list_id = l.id and kind = 'look'), 'add', (select code from public.list_links where list_id = l.id and kind = 'add'),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.user_id, 'name', coalesce(nullif(f.display_name, ''), f.username, 'Somebody'), 'can_add', p.can_add) order by p.can_add desc, p.joined_at), '[]')
      from public.list_people p join public.profiles f on f.id = p.user_id where p.list_id = l.id))
  from public.lists l where l.id = p_list and l.owner_id = auth.uid();
$$;
-- Turning a link off makes it stop working; the people who came in stay. Turning it on again gives a new one.
create function public.my_set_link(p_list bigint, p_kind text, p_on boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_code text;
begin
  l := public.own_list(p_list);
  if p_kind is null or p_kind not in ('look', 'add') then raise exception 'Unknown link'; end if;
  if not coalesce(p_on, false) then delete from public.list_links where list_id = p_list and kind = p_kind; return null; end if;
  if l.taken_down_at is not null then raise exception 'We took this list out of sight, so you cannot share it'; end if;
  insert into public.list_links (list_id, kind) values (p_list, p_kind) on conflict do nothing;
  select code into v_code from public.list_links where list_id = p_list and kind = p_kind;
  return v_code;
end $$;
create function public.my_remove_person(p_list bigint, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  l := public.own_list(p_list);
  delete from public.list_people where list_id = p_list and user_id = p_user;
  if not found then return; end if;
  -- A public list they can go on following like anybody else.
  if l.visibility = 'private' then delete from public.list_follows where list_id = p_list and user_id = p_user; end if;
  perform public.refresh_list(p_list);
end $$;

-- A list through its link, for anybody who has it. my_list_page() counts the caller's own ticks, if there is a caller.
create function public.shared_list(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id::text, 'slug', l.slug, 'name', l.name, 'description', l.description, 'category', public.list_category(l.id), 'icon', l.icon, 'hue', l.hue,
    'can_add', k.kind = 'add', 'by', (select coalesce(nullif(f.display_name, ''), f.username) from public.profiles f where f.id = l.owner_id),
    'mine', l.owner_id is not distinct from auth.uid(), 'joined', coalesce((select p.can_add or k.kind = 'look' from public.list_people p where p.list_id = l.id and p.user_id = auth.uid()), false),
    'page', public.my_list_page(l.id, null, 'all', case when exists (select 1 from public.list_members m where m.list_id = l.id and m.rank is not null and not m.excluded) then 'rank' else 'az' end, null, 500, 0),
    'points', public.my_list_points(l.id, null, 4000))
  from public.list_links k join public.lists l on l.id = k.list_id
  where k.code = p_code and l.owner_id is not null and l.taken_down_at is null;
$$;
-- Takes the caller in, and puts the list on their Home.
create function public.join_shared(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); l public.lists; v_add boolean; v_new boolean;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select k.kind = 'add' into v_add from public.list_links k where k.code = p_code;
  select x.* into l from public.list_links k join public.lists x on x.id = k.list_id
    where k.code = p_code and x.owner_id is not null and x.taken_down_at is null for update of x;
  if l.id is null then raise exception 'This link does not work any more'; end if;
  if l.owner_id = v_me then return l.slug; end if;
  if (select count(*) from public.list_people where list_id = l.id and (can_add or not v_add)) >= (case when v_add then 50 else 1000 end)
    and not exists (select 1 from public.list_people where list_id = l.id and user_id = v_me) then raise exception 'This list is full'; end if;
  v_new := v_add and not exists (select 1 from public.list_people where list_id = l.id and user_id = v_me and can_add);
  insert into public.list_people as p (list_id, user_id, can_add) values (l.id, v_me, v_add)
    on conflict (list_id, user_id) do update set can_add = p.can_add or excluded.can_add;
  insert into public.list_follows (user_id, list_id, position)
    select v_me, l.id, coalesce(max(position), -1) + 1 from public.list_follows where user_id = v_me on conflict do nothing;
  if v_new then
    insert into public.notices (user_id, list_id, kind) values (l.owner_id, l.id, 'joined')
      on conflict (list_id) where kind = 'joined' and seen_at is null do update set n = public.notices.n + 1, created_at = now();
  end if;
  perform public.refresh_list(l.id);
  return l.slug;
end $$;

-- Unfollowing a private list is leaving it.
create or replace function public.list_unfollowed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[]; v_cat int;
begin
  delete from public.list_people p using public.lists l
    where l.id = old.list_id and p.list_id = l.id and p.user_id = old.user_id and (l.visibility = 'private' or not p.can_add);
  if not exists (select 1 from public.lists where id = old.list_id and left_at is not null)
    or exists (select 1 from public.list_follows where list_id = old.list_id) then return null; end if;
  select array_agg(entity_id) into v_ids from public.list_members where list_id = old.list_id;
  delete from public.lists where id = old.list_id returning catalogue_id into v_cat;
  delete from public.catalogues where id = v_cat;
  perform public.settle_added(v_ids);
  return null;
end $$;

-- Adding to a list -----------------------------------------------------------------------------------
-- The maker, or somebody they let in to add.
create function public.addable_list(p_id bigint) returns public.lists
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into l from public.lists x where x.id = p_id and (x.owner_id = auth.uid() or x.owner_id is not null and x.taken_down_at is null
    and exists (select 1 from public.list_people p where p.list_id = x.id and p.user_id = auth.uid() and p.can_add)) for update;
  if l.id is null then raise exception 'This is not a list of yours'; end if;
  return l;
end $$;

-- An OpenStreetMap id, such as N240109189. The place itself comes from the person's own phone, so such an id is never
-- trusted as a key: only a checked thing, one of your own, or one with the same name and spot counts as the same.
create index entities_osm_idx on public.entities ((attributes ->> 'osm')) where attributes ? 'osm';

-- Puts things on a list. p_items: {"id": "12"} for things that exist, {"name": "Keutenberg"} for new ones, which may also have
-- type (a category), lat, lng, country (ISO code), city, address and osm. Any may have a note: the maker's line.
create or replace function public.put_on_own_list(l public.lists, p_items jsonb, out added bigint[], out was_off jsonb, out made bigint[])
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_ids bigint[] := '{}'; v_notes text[] := '{}'; v_type int; v_ranked boolean; v_seen jsonb := '{}';
  x jsonb; v_id bigint; v_name text; v_key text; v_lat float8; v_lng float8; v_placed bigint[];
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then raise exception 'At most 500 things at a time'; end if;
  if (select count(*) from public.list_members where list_id = l.id and not excluded) + jsonb_array_length(p_items) > 5000 then
    raise exception 'A list holds up to 5,000 things'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'id' is null) then
    -- One at a time per person, or two quick taps make the same thing twice.
    perform pg_advisory_xact_lock(hashtextextended('own things' || v_me::text, 0));
    if (select count(*) from public.entities where created_by = v_me and status in ('draft', 'unchecked')) + jsonb_array_length(p_items) > 2000 then
      raise exception 'You have added a lot of new things already. Suggest them to us instead'; end if;
  end if;
  select id into v_type from public.entity_types where key = public.addable_category(public.list_category(l.id));

  for x in select value from jsonb_array_elements(p_items) loop
    if length(x ->> 'note') > 200 then raise exception 'Keep a line under 200 letters'; end if;
    if x ->> 'id' is not null then
      v_id := public.resolve_entity((x ->> 'id')::bigint);
      if not exists (select 1 from public.entities e where e.id = v_id and (e.status in ('active', 'unchecked') or e.status = 'draft' and e.created_by = v_me)) then
        raise exception 'One of these things is not there any more'; end if;
    else
      v_name := trim(coalesce(x ->> 'name', '')); v_lat := (x ->> 'lat')::float8; v_lng := (x ->> 'lng')::float8;
      if length(v_name) not between 1 and 200 then raise exception 'A name has 1 to 200 letters'; end if;
      if (v_lat is null) <> (v_lng is null) or not coalesce(v_lat between -90 and 90 and v_lng between -180 and 180, v_lat is null) then raise exception 'That place is not on the map'; end if;
      if length(x ->> 'address') > 200 or length(x ->> 'city') > 100 then raise exception 'That address is too long'; end if;
      if x ->> 'osm' !~ '^[NWR][0-9]{1,15}$' then raise exception 'Unknown place'; end if;
      v_key := concat_ws('|', v_name, v_lat, v_lng);
      v_id := (v_seen ->> v_key)::bigint;
      if v_id is null and x ? 'osm' and x ->> 'osm' is not null then
        select e.id into v_id from public.entities e where e.attributes ->> 'osm' = x ->> 'osm' and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
            or e.status = 'unchecked' and e.canonical_name = v_name and abs(e.lat - v_lat) < 0.002 and abs(e.lng - v_lng) < 0.002)
          order by e.status = 'active' desc, e.created_by = v_me desc nulls last, e.id limit 1;
        v_id := public.resolve_entity(v_id);
      end if;
      if v_id is null then
        insert into public.entities (entity_type_id, canonical_name, slug, source, status, created_by, lat, lng, attributes)
          values (coalesce((select t.id from public.entity_types t where t.key = public.addable_category(x ->> 'type') and t.key <> 'other' and t.merged_into_id is null
              and public.list_category(l.id) = 'other'), v_type), v_name, public.slugify(v_name), 'pinpoint', 'draft', v_me, v_lat, v_lng,
            jsonb_strip_nulls(jsonb_build_object('address', nullif(trim(x ->> 'address'), ''), 'city', nullif(trim(x ->> 'city'), ''), 'osm', x ->> 'osm')))
          returning id into v_id;
        update public.entities set natural_key = id::text where id = v_id;
        made := made || v_id;
        insert into public.containment_edges (child_id, parent_id, kind)
          select v_id, public.resolve_entity(c.id), 'geographic' from public.entities c where c.source = 'iso3166' and c.natural_key = upper(x ->> 'country');
        if found then v_placed := v_placed || v_id; end if;
      end if;
      v_seen := v_seen || jsonb_build_object(v_key, v_id);
    end if;
    v_ids := v_ids || v_id;
    v_notes := v_notes || nullif(trim(regexp_replace(x ->> 'note', '\s+', ' ', 'g')), '');
  end loop;
  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth) select i, i, 'geographic', 0 from unnest(made) i;
  if v_placed is not null then perform public.refresh_entities(v_placed); end if;

  select coalesce(jsonb_agg(entity_id), '[]') into was_off from public.list_members where list_id = l.id and entity_id = any(v_ids) and excluded;
  v_ranked := exists (select 1 from public.list_members where list_id = l.id and rank is not null and not excluded);
  with given as (
    select id, min(o) as o, (array_agg(note order by o) filter (where note is not null))[1] as note from unnest(v_ids, v_notes) with ordinality t(id, note, o) group by id
  ), a as (
    insert into public.list_members as m (list_id, entity_id, ordinal, rank, pinned, note)
      select l.id, g.id, b.o + g.n, case when v_ranked then b.r + g.n end, true, case when l.owner_id = v_me then g.note end
      from (select id, note, row_number() over (order by o) as n from given
            where not exists (select 1 from public.list_members h where h.list_id = l.id and h.entity_id = given.id and not h.excluded)) g,
        (select coalesce(max(ordinal), 0) as o, coalesce(max(rank) filter (where not excluded), 0) as r from public.list_members where list_id = l.id) b
      on conflict (list_id, entity_id) do update set excluded = false, pinned = true, ordinal = excluded.ordinal, rank = excluded.rank, note = excluded.note
      returning m.entity_id)
  select array_agg(entity_id) into added from a;

  delete from public.list_added where list_id = l.id and entity_id = any(added);
  if l.owner_id <> v_me then insert into public.list_added (list_id, entity_id, user_id) select l.id, i, v_me from unnest(added) i; end if;
end $$;

-- Where a thing you added yourself is: also after it was made.
create or replace function public.my_save_thing(p_id bigint, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not public.is_my_thing(p_id) then raise exception 'Others use this one too. Suggest an edit instead'; end if;
  if exists (select 1 from jsonb_object_keys(p_fields) k where k not in ('name', 'countries', 'place', 'a.address', 'a.city', 'a.osm')) then raise exception 'Unknown field'; end if;
  if length(p_fields ->> 'a.address') > 200 or length(p_fields ->> 'a.city') > 100 or p_fields ->> 'a.osm' !~ '^[NWR][0-9]{1,15}$' then raise exception 'That address is too long'; end if;
  perform public.write_entity_fields(p_id, p_fields);
  -- Its country decides which other lists a log of it moves, and only you can have logged it.
  if p_fields ? 'countries' then perform public.recompute_user_progress(auth.uid()); end if;
end $$;

-- A list to edit: all of it for its maker, adding only for somebody they let in (role "adder").
create or replace function public.my_own_list(p_id bigint, p_q text default null, p_limit int default 200, p_offset int default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (
    select l.id, case when l.owner_id = auth.uid() then 'maker' else 'adder' end as role
    from public.lists l where l.id = p_id and (l.owner_id = auth.uid() or l.owner_id is not null and l.taken_down_at is null
      and exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = auth.uid() and p.can_add))
  ), m as (
    select lm.rank, lm.ordinal, lm.note, e.id, e.canonical_name, e.name_key, e.created_by, t.key as type_key, a.user_id as added_by
    from me join public.list_members lm on lm.list_id = me.id and not lm.excluded
    join public.entities e on e.id = lm.entity_id join public.entity_types t on t.id = e.entity_type_id
    left join public.list_added a on a.list_id = lm.list_id and a.entity_id = lm.entity_id
  ), hit as (
    select * from m where nullif(trim(p_q), '') is null or strpos(name_key, public.f_unaccent(trim(p_q))) > 0
  ), page as (
    select *, row_number() over (order by rank nulls last, ordinal nulls first, canonical_name, id) as o from hit
    order by o limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('id', l.id::text, 'role', me.role, 'name', l.name, 'slug', l.slug, 'description', l.description, 'default_order', l.default_order,
    'category', public.list_category(l.id), 'themes', public.list_own_themes(l.id), 'details', public.list_own_details(l.id),
    'public', l.visibility <> 'private', 'icon', l.icon, 'hue', l.hue, 'taken_down', l.taken_down_at is not null, 'review', l.review_state, 'check_at', public.followers_for_check(),
    'followers', (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id <> l.owner_id),
    'ranked', exists (select 1 from m where rank is not null), 'things', (select count(*) from m), 'found', (select count(*) from hit),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'type', type_key, 'rank', rank, 'note', note,
        'mine', created_by is not null and public.is_my_thing(id), 'off', me.role = 'maker' or added_by is not distinct from auth.uid(),
        'by', case when added_by <> auth.uid() then (select coalesce(nullif(f.display_name, ''), f.username, 'Somebody') from public.profiles f where f.id = added_by) end,
        'countries', case when created_by = auth.uid() then public.entity_country_codes(id) end) order by o), '[]') from page))
  from me join public.lists l on l.id = me.id;
$$;

-- Every list you can put things on: yours, newest first, then those of others.
create or replace function public.my_lists_for(p_entity bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'category', t.key, 'icon', l.icon, 'hue', l.hue,
    'on', exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = p_entity and not m.excluded)) order by l.owner_id = (select auth.uid()) desc, l.created_at desc, l.id desc), '[]')
  from public.lists l left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types t on t.id = c.entity_type_id
  where l.owner_id = (select auth.uid()) or l.id in (select p.list_id from public.list_people p where p.user_id = (select auth.uid()) and p.can_add);
$$;

-- Small changes to bigger functions. The rest of each stays whatever the latest version is.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$ begin
  perform pg_temp.patch('public.my_list_add(bigint,jsonb)', 'public.own_list(p_list)', 'public.addable_list(p_list)');
  perform pg_temp.patch('public.my_list_remove(bigint,bigint)', 'l := public.own_list(p_list);', 'l := public.addable_list(p_list);
  if l.owner_id <> auth.uid() and not exists (select 1 from public.list_added where list_id = p_list and entity_id = p_entity and user_id = auth.uid()) then
    raise exception ''Somebody else put that on this list. Only its maker can take it off''; end if;');
  -- A thing you added to somebody's list stays yours to edit.
  perform pg_temp.patch('public.is_my_thing(bigint)', 'l.owner_id is distinct from e.created_by', 'l.owner_id is distinct from e.created_by
                      and not exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = e.created_by and p.can_add)');
  -- A private list counts for the people on it as well.
  perform pg_temp.patch('public.refresh_list(bigint)', 'l.owner_id = g.user_id)', 'l.owner_id = g.user_id or exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = g.user_id))');
  perform pg_temp.patch('public.recompute_user_progress(uuid)', 'vl.owner_id = p_user_id)', 'vl.owner_id = p_user_id or exists (select 1 from public.list_people lp where lp.list_id = vl.id and lp.user_id = p_user_id))');
  -- Made private: the people who came in through a link stay with the list itself, other followers get their copy. Removed: everybody gets the copy.
  -- The parts a follower chose for Home move along with the copy.
  perform pg_temp.patch('public.leave_behind(public.lists)', 'update public.list_tick_exceptions set', 'update public.list_part_choices set list_id = v_new where list_id = l.id and user_id <> l.owner_id;
  update public.list_tick_exceptions set');
  perform pg_temp.patch('public.leave_behind(public.lists)', 'user_id <> l.owner_id', 'user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id)');
  perform pg_temp.patch('public.my_delete_list(bigint)', 'if l.visibility <> ''private'' then perform public.leave_behind(l); end if;', 'delete from public.list_people where list_id = p_id;
  perform public.leave_behind(l);');
  perform pg_temp.patch('public.my_copy_list(bigint)', 'x.left_at is not null and public.i_follow(x.id)', 'x.left_at is not null and public.i_follow(x.id) or x.owner_id is not null and x.taken_down_at is null and public.i_joined(x.id)');
end $$;
drop function pg_temp.patch(regprocedure, text, text);

-- Function access. Supabase grants every new function to everyone, so take that back first.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('i_joined', 'shared_draft', 'my_list_links', 'my_set_link', 'my_remove_person', 'shared_list', 'join_shared', 'addable_list')
  loop execute format('revoke execute on function %s from public, anon, authenticated', f); end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('i_joined', 'shared_draft', 'my_list_links', 'my_set_link', 'my_remove_person', 'shared_list', 'join_shared')
  loop execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
-- The policies ask these for signed-out visitors as well, and a shared link works without an account.
grant execute on function public.i_joined(bigint), public.shared_draft(bigint), public.shared_list(text) to anon;
