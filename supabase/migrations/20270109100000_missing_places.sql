-- A place that is missing from a list of ours that holds everything of a kind (McDonald's, castles): who misses it adds it and it
-- counts for them at once. For everybody else it is not there until somebody approves it in the back-end (Alex, 28 Dec 2026).

alter table public.lists add column takes_missing boolean not null default false;
comment on column public.lists.takes_missing is 'A list of ours with everything of a kind, where people can add a place that is missing.';
update public.lists l set takes_missing = true
  where l.owner_id is null and l.left_at is null and l.yours_first and l.visibility = 'public'
    and exists (select 1 from public.catalogues c join public.entity_types t on t.id = c.entity_type_id
      where c.id = l.catalogue_id and t.primitive = 'place' and t.key not in ('city', 'country', 'territory', 'state', 'continent', 'airline'));

-- Who waits for what. The thing is on list_members already; the row rules below hide it from everybody without a row here.
-- `how`: found in our own source, on the map, or where somebody stood, pointed or typed. `ours`: our source knows it too.
create table public.list_waiting (
  list_id bigint not null,
  entity_id bigint not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  how text not null check (how in ('source', 'map', 'here', 'pin', 'address')),
  ours boolean not null default false,
  key uuid not null,
  created_at timestamptz not null default now(),
  primary key (list_id, entity_id, user_id),
  unique (user_id, key),
  -- Checked at the end, so this row is there before the thing goes on the list and nothing counts it by mistake.
  foreign key (list_id, entity_id) references public.list_members (list_id, entity_id) on delete cascade deferrable initially deferred
);
create index list_waiting_entity_idx on public.list_waiting (entity_id);
alter table public.list_waiting enable row level security;
create policy "own waiting" on public.list_waiting for select to anon, authenticated using (user_id = (select auth.uid()));
revoke all on public.list_waiting from public, anon, authenticated;
grant select on public.list_waiting to anon, authenticated;

-- What somebody else added and nobody approved yet. Only ids, which say nothing: the things themselves stay hidden.
create function public.waiting_for_others() returns table (list_id bigint, entity_id bigint)
language sql stable security definer rows 10 set search_path = '' as $$
  select w.list_id, w.entity_id from public.list_waiting w
  group by 1, 2 having not coalesce(bool_or(w.user_id = (select auth.uid())), false)
$$;
revoke all on function public.waiting_for_others() from public;
grant execute on function public.waiting_for_others() to anon, authenticated;

alter policy "members follow their list" on public.list_members
  using (list_id in (select l.id from public.lists l) and (list_id, entity_id) not in (select w.list_id, w.entity_id from public.waiting_for_others() w));
alter policy "places follow their list" on public.list_member_places
  using (list_id in (select l.id from public.lists l) and (list_id, entity_id) not in (select w.list_id, w.entity_id from public.waiting_for_others() w));

-- How many of your own that still wait are in a part of a list.
create function public.my_waiting_in(p_list bigint, p_part bigint) returns int language sql stable set search_path = '' as $$
  select count(*)::int from public.list_waiting w where w.list_id = p_list
    and exists (select 1 from public.list_member_places p where p.list_id = w.list_id and p.entity_id = w.entity_id and p.place_id = p_part offset 0)
$$;
revoke all on function public.my_waiting_in(bigint, bigint) from public;
grant execute on function public.my_waiting_in(bigint, bigint) to anon, authenticated;

-- What everybody sees never counts them, and what somebody has never goes over the total: their own come on top of it.
do $$
declare f text; a text; b text; d text;
begin
  for f, a, b in values
    ('count_list_sizes(bigint[])', 'where m.list_id = s.list_id and not m.excluded)', 'where m.list_id = s.list_id and not m.excluded
      and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id))'),
    ('refresh_entities(bigint[])', 'where list_id = any(v_lists) and place_id = any(v_places) group by 1, 2;', 'where list_id = any(v_lists) and place_id = any(v_places)
      and (list_id, entity_id) not in (select w.list_id, w.entity_id from public.list_waiting w) group by 1, 2;'),
    ('refresh_types(bigint[])', 'where list_id = any (v_lists) and place_id = any (v_parts) group by 1, 2;', 'where list_id = any (v_lists) and place_id = any (v_parts)
      and (list_id, entity_id) not in (select w.list_id, w.entity_id from public.list_waiting w) group by 1, 2;'),
    ('refresh_list(bigint)', 'from public.list_member_places where list_id = p_list group by 1, 2;', 'from public.list_member_places where list_id = p_list
      and (list_id, entity_id) not in (select w.list_id, w.entity_id from public.list_waiting w) group by 1, 2;'),
    ('refresh_list_member_places()', 'count(*)::int from pg_temp.fresh_places f group by 1, 2', 'count(*)::int from pg_temp.fresh_places f
    where (f.list_id, f.entity_id) not in (select w.list_id, w.entity_id from public.list_waiting w) group by 1, 2'),
    ('compare_list(text,text,text,integer,integer)', 'on lm.list_id = li.id and not lm.excluded', 'on lm.list_id = li.id and not lm.excluded
      and not exists (select 1 from public.list_waiting w where w.list_id = lm.list_id and w.entity_id = lm.entity_id)'),
    ('profile_page(text,text)', 'on lm.list_id = sh.id and not lm.excluded', 'on lm.list_id = sh.id and not lm.excluded
      and not exists (select 1 from public.list_waiting w where w.list_id = lm.list_id and w.entity_id = lm.entity_id)'),
    ('settle_added(bigint[])', 'where m.entity_id = x.id and not m.excluded and (l.visibility', 'where m.entity_id = x.id and not m.excluded
                  and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id) and (l.visibility'),
    ('is_my_thing(bigint)', 'where m.entity_id = e.id and not m.excluded and l.owner_id is distinct from e.created_by', 'where m.entity_id = e.id and not m.excluded and l.owner_id is distinct from e.created_by
                      and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)'),
    ('admin_list(bigint,text,text,integer,integer)', 'where lm.list_id = p_id', 'where lm.list_id = p_id
        and not exists (select 1 from public.list_waiting w where w.list_id = lm.list_id and w.entity_id = lm.entity_id)'),
    ('admin_lists(text,text,integer,integer)', 'where m.list_id = b.id and not m.excluded', 'where m.list_id = b.id and not m.excluded
          and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)'),
    ('my_lists_progress_in_parts(bigint[])', 'select z.list_id, coalesce(h.n, 0), z.members
', 'select z.list_id, coalesce(h.n, 0), z.members + (select count(*)::int from public.list_waiting w where w.list_id = z.list_id)
'),
    -- The name search knows only what everybody can find.
    ('my_long_list_page(bigint,bigint,text,integer,integer,text,text,double precision,double precision)', '        select unnest(found)
', '        select unnest(found)
        union
        select w.entity_id from public.list_waiting w join public.entities we on we.id = w.entity_id where w.list_id = p_list_id and we.name_key like all (public.word_patterns(p_q))
'),
    ('my_parts_progress(bigint[],bigint[])', 'coalesce(h.n, 0), c.members', 'coalesce(h.n, 0), c.members + public.my_waiting_in(c.list_id, c.place_id)'),
    ('my_followed_progress()', 'then (select c.members from', 'then (select c.members + public.my_waiting_in(c.list_id, c.place_id) from'),
    ('my_list_lines(bigint[])', 'select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members', 'select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members + public.my_waiting_in(l.list_id, l.part_id)')
  loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed: %', f, a; end if;
    execute replace(d, a, b);
  end loop;
end $$;

-- A deleted account takes along what it added and nobody approved.
do $$
declare d text := pg_get_functiondef('public.my_delete_account()'::regprocedure); a text := 'delete from public.logs where user_id = me;';
begin
  if strpos(d, a) = 0 then raise exception 'my_delete_account has changed'; end if;
  execute replace(d, a, a || '
  delete from public.list_members m using public.list_waiting w where w.user_id = me and m.list_id = w.list_id and m.entity_id = w.entity_id
    and not exists (select 1 from public.list_waiting o where o.list_id = w.list_id and o.entity_id = w.entity_id and o.user_id <> me);');
end $$;

-- What the list has close to a spot already, so the same place doesn't come in twice. Your own that still wait count too.
create function public.list_close_by(p_list bigint, p_lat float8, p_lng float8, p_metres int default 150)
returns table (id bigint, name text, slug text, type text, attributes jsonb, metres int)
language sql stable set search_path = '' as $$
  with spot as (select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g where p_lat between -90 and 90 and p_lng between -180 and 180)
  select e.id, e.canonical_name, e.slug, t.key, e.attributes, round(extensions.st_distance(e.geog, (select g from spot)))::int
  from public.entities e join public.entity_types t on t.id = e.entity_type_id
  where extensions.st_dwithin(e.geog, (select g from spot), least(p_metres, 2000))
    and exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = e.id and not m.excluded offset 0)
  order by e.geog operator(extensions.<->) (select g from spot) limit 5
$$;
revoke all on function public.list_close_by(bigint, float8, float8, int) from public;
grant execute on function public.list_close_by(bigint, float8, float8, int) to anon, authenticated;

-- The city of a new place: the one that was typed when it is close, else that of the nearest thing on the list.
create function public.city_for_new(p_list bigint, p_id bigint, p_city text) returns bigint
language sql stable security definer set search_path = '' as $$
  with me as (select e.geog from public.entities e where e.id = p_id and e.geog is not null)
  select coalesce(
    (select c.id from me, public.entities c join public.entity_types t on t.id = c.entity_type_id and t.key = 'city'
      where nullif(trim(p_city), '') is not null and c.status = 'active' and (c.name_key = public.f_unaccent(trim(p_city))
        or exists (select 1 from public.entity_aliases a where a.entity_id = c.id and public.f_unaccent(a.alias) = public.f_unaccent(trim(p_city)) offset 0))
        and extensions.st_dwithin(c.geog, me.geog, 40000)
      order by c.geog operator(extensions.<->) me.geog limit 1),
    (select x.place_id from me cross join lateral (
        select e.id from public.entities e where extensions.st_dwithin(e.geog, me.geog, 8000) and e.id <> p_id
          and exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = e.id and not m.excluded offset 0)
        order by e.geog operator(extensions.<->) me.geog limit 5) n
      cross join lateral (select p.place_id from public.list_member_places p join public.entities c on c.id = p.place_id
        join public.entity_types t on t.id = c.entity_type_id and t.key = 'city' where p.list_id = p_list and p.entity_id = n.id offset 0) x limit 1))
$$;
revoke all on function public.city_for_new(bigint, bigint, text) from public, anon, authenticated;

-- Adds a place that a list of ours misses. The tick is a log like any other and goes by itself. Sent twice with one key it is there once.
-- An admin's own goes on the list for everybody straight away.
create function public.my_add_missing(p_key uuid, p_list bigint, p_item jsonb, p_how text, p_ours boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.lists; t record; v_id bigint; v_city bigint; v_type int; v_live boolean := public.is_admin();
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  select w.entity_id into v_id from public.list_waiting w where w.user_id = me and w.key = p_key;
  if v_id is not null then return v_id; end if;
  select * into l from public.lists x where x.id = p_list and x.takes_missing and x.owner_id is null and x.visibility = 'public';
  if l.id is null then raise exception 'Nothing can be added to that list'; end if;
  if (p_item ->> 'lat') is null or (p_item ->> 'lng') is null then raise exception 'Say where it is first'; end if;
  -- What they added and took off again is no use to anybody.
  declare v_gone jsonb;
  begin
    with gone as (delete from public.list_members m using public.list_waiting w
        where w.user_id = me and w.created_at < now() - interval '1 day' and m.list_id = w.list_id and m.entity_id = w.entity_id
          and not exists (select 1 from public.logs g where g.user_id = me and g.entity_id = w.entity_id)
          and not exists (select 1 from public.way_ticks g where g.user_id = me and g.entity_id = w.entity_id)
          and not exists (select 1 from public.list_waiting o where o.list_id = w.list_id and o.entity_id = w.entity_id and o.user_id <> me)
        returning m.entity_id)
    select jsonb_agg(entity_id) into v_gone from gone;
    perform public.drop_unused(v_gone);
  end;
  if not v_live and (select count(*) from public.entities where created_by = me and status in ('draft', 'unchecked')) >= 2000 then
    raise exception 'You have added a lot of new things already. Suggest them to us instead'; end if;
  select c.entity_type_id into v_type from public.catalogues c where c.id = l.catalogue_id;
  t := public.own_thing(p_item - 'kind', v_type);
  v_id := t.id;
  if t.made then
    if (select key from public.entity_types where id = v_type) = 'mcdonalds' then
      update public.entities set attributes = attributes || '{"brand": "McDonald''s"}' where id = v_id; end if;
    v_city := public.city_for_new(l.id, v_id, p_item ->> 'city');
    insert into public.containment_edges (child_id, parent_id, kind) select v_id, v_city, 'geographic' where v_city is not null on conflict do nothing;
  end if;
  if exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = v_id and not m.excluded
      and not exists (select 1 from public.list_waiting w where w.list_id = l.id and w.entity_id = v_id)) then return v_id; end if;
  if v_live then update public.entities set status = 'active' where id = v_id and status in ('draft', 'unchecked');
  else insert into public.list_waiting (list_id, entity_id, user_id, how, ours, key) values (l.id, v_id, me, p_how, coalesce(p_ours, false), p_key) on conflict (list_id, entity_id, user_id) do nothing;
  end if;
  -- Pinned, so that no load takes it off again.
  insert into public.list_members as m (list_id, entity_id, pinned) values (l.id, v_id, true)
    on conflict (list_id, entity_id) do update set excluded = false, pinned = true where m.excluded;
  perform public.refresh_entities(array[v_id]);
  if v_live then
    perform public.count_list_sizes(array[l.id]);
    perform public.note_edit('list_add', v_id, l.id, l.name, (select canonical_name from public.entities where id = v_id) || ' added',
      jsonb_build_object('added', jsonb_build_array(v_id), 'excluded', '[]'::jsonb, 'new', '[]'::jsonb));
  end if;
  return v_id;
end $$;
revoke all on function public.my_add_missing(uuid, bigint, jsonb, text, boolean) from public, anon;
grant execute on function public.my_add_missing(uuid, bigint, jsonb, text, boolean) to authenticated;

-- What waits to be approved. Two people who added the same place are one row, because it is within 150 metres on the same list.
-- Never who added it. What somebody took off again doesn't wait any more.
create function public.admin_missing() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (
    with w as materialized (
      select w.list_id, w.entity_id, count(*)::int as people, bool_or(w.ours or w.how = 'source') as ours, min(w.created_at) as at, bool_or(w.how = 'here') as here, e.geog
      from public.list_waiting w join public.entities e on e.id = w.entity_id
      where exists (select 1 from public.log_reach g where g.user_id = w.user_id and g.entity_id = w.entity_id and g.status = 'logged' offset 0)
        or exists (select 1 from public.way_ticks g where g.user_id = w.user_id and g.entity_id = w.entity_id offset 0)
      group by w.list_id, w.entity_id, e.geog
    ), first as (
      select a.*, (select min(b.entity_id) from w b where b.list_id = a.list_id and extensions.st_dwithin(a.geog, b.geog, 150)) as of from w a
    ), one as (
      select f.list_id, f.of as id, sum(f.people)::int as people, bool_or(f.ours) as ours, bool_or(f.here) as here, min(f.at) as at, jsonb_agg(f.entity_id::text order by f.entity_id) as things
      from first f group by 1, 2 order by min(f.at), 2 limit 100
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', o.id::text, 'list', l.name, 'list_id', l.id::text, 'type', t.key, 'name', e.canonical_name, 'address', coalesce(e.attributes ->> 'known', e.attributes ->> 'address'),
        'city', coalesce((select c.canonical_name from public.list_member_places p join public.entities c on c.id = p.place_id join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
          where p.list_id = o.list_id and p.entity_id = o.id limit 1), e.attributes ->> 'city'),
        'country', public.entity_country_codes(e.id) ->> 0, 'lat', e.lat, 'lng', e.lng, 'people', o.people, 'ours', o.ours, 'here', o.here, 'at', o.at, 'things', o.things,
        'near', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id::text, 'name', n.canonical_name, 'type', n.key, 'address', n.address, 'lat', n.lat, 'lng', n.lng, 'metres', n.metres) order by n.metres), '[]') from (
            select x.id, x.canonical_name, xt.key, coalesce(x.attributes ->> 'known', x.attributes ->> 'address') as address, x.lat, x.lng, round(extensions.st_distance(x.geog, e.geog))::int as metres
            from public.entities x join public.entity_types xt on xt.id = x.entity_type_id
            where extensions.st_dwithin(x.geog, e.geog, 3000)
              and exists (select 1 from public.list_members m where m.list_id = o.list_id and m.entity_id = x.id and not m.excluded offset 0)
              and not exists (select 1 from public.list_waiting q where q.list_id = o.list_id and q.entity_id = x.id offset 0)
            order by x.geog operator(extensions.<->) e.geog limit 6) n)) order by o.at, o.id), '[]')
    from one o join public.lists l on l.id = o.list_id join public.entities e on e.id = o.id join public.entity_types t on t.id = e.entity_type_id);
end $$;

do $$
declare d text := pg_get_functiondef('public.health_area(text)'::regprocedure);
begin
  if strpos(d, '''my_together'')') = 0 then raise exception 'health_area has changed'; end if;
  execute replace(d, '''my_together'')', '''my_together'', ''my_add_missing'')');
end $$;

alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check check (kind in ('approved', 'declined', 'taken_down', 'followers', 'suggested', 'joined', 'invited', 'used', 'not_used', 'given', 'visual', 'left_off'));
alter table public.notices add column thing text;

-- Yes: on the list for everybody. No: off the list of who added it, with the reason; their log stays in the diary.
-- "We have it": their log goes to the one we have. All of `p_things` are one place.
create function public.admin_settle_missing(p_list bigint, p_things bigint[], p_answer text, p_into bigint default null, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_first bigint; v_name text; l public.lists; v_was jsonb; v_id bigint; v_edit bigint;
begin
  perform public.require_admin();
  select * into l from public.lists where id = p_list;
  perform 1 from public.entities where id = any (p_things) order by id for update;
  select jsonb_agg(to_jsonb(w) || jsonb_build_object('status', e.status)), min(w.entity_id) into v_was, v_first
    from public.list_waiting w join public.entities e on e.id = w.entity_id where w.list_id = p_list and w.entity_id = any (p_things);
  if v_first is null then raise exception 'Someone decided on this one already'; end if;
  select canonical_name into v_name from public.entities where id = v_first;
  if p_answer = 'no' and nullif(trim(p_reason), '') is null then raise exception 'Say why, because who added it reads that'; end if;
  if p_answer = 'have' and not exists (select 1 from public.entities where id = p_into and status = 'active' and id <> all (p_things)) then raise exception 'Pick the one we have'; end if;

  if p_answer = 'no' then
    insert into public.notices (user_id, list_id, kind, reason, thing)
      select distinct (x ->> 'user_id')::uuid, p_list, 'left_off', left(trim(p_reason), 300), v_name from jsonb_array_elements(v_was) x on conflict do nothing;
    delete from public.list_waiting where list_id = p_list and entity_id = any (p_things);
    delete from public.list_members m using public.entities e where m.list_id = p_list and m.entity_id = any (p_things) and e.id = m.entity_id and e.status = 'draft';
    update public.list_members set excluded = true where list_id = p_list and entity_id = any (p_things);
    perform public.refresh_entities(p_things);
    return public.note_edit('missing_no', v_first, p_list, l.name, v_name || ' left off', jsonb_build_object('waiting', v_was));
  end if;

  delete from public.list_waiting where list_id = p_list and entity_id = any (p_things);
  if p_answer = 'have' then
    delete from public.list_members where list_id = p_list and entity_id = any (p_things);
    -- Added as a castle while we have it as a museum: ours says what it is.
    update public.entities e set entity_type_id = o.entity_type_id from public.entities o where e.id = any (p_things) and e.status in ('draft', 'unchecked') and o.id = p_into and e.entity_type_id <> o.entity_type_id;
    foreach v_id in array p_things loop v_edit := public.merge_into(v_id, p_into); end loop;
    perform public.refresh_entities(p_things || p_into);
    return v_edit;
  elsif p_answer <> 'yes' then raise exception 'Unknown answer';
  end if;
  foreach v_id in array p_things loop
    if v_id <> v_first then
      delete from public.list_members where list_id = p_list and entity_id = v_id;
      perform public.merge_into(v_id, v_first);
    end if;
  end loop;
  update public.entities set status = 'active' where id = v_first and status in ('draft', 'unchecked');
  perform public.refresh_entities(p_things);
  perform public.count_list_sizes(array[p_list]);
  return public.note_edit('missing_yes', v_first, p_list, l.name, v_name || ' added', jsonb_build_object('waiting', v_was));
end $$;
revoke all on function public.admin_missing(), public.admin_settle_missing(bigint, bigint[], text, bigint, text) from public, anon, authenticated;
grant execute on function public.admin_missing(), public.admin_settle_missing(bigint, bigint[], text, bigint, text) to authenticated;

-- Undo of a yes or a no: it waits again.
do $$
declare d text := pg_get_functiondef('public.admin_undo(bigint)'::regprocedure); a text := '  elsif h.action = ''merge'' then'; c text := '        when h.action = ''list_order'' then n.list_id';
begin
  if strpos(d, a) = 0 or strpos(d, c) = 0 then raise exception 'admin_undo has changed'; end if;
  d := replace(d, c, '        when h.action in (''missing_yes'', ''missing_no'') then n.entity_id = h.entity_id and n.action in (''missing_yes'', ''missing_no'', ''edit_entity'', ''merge'', ''remove_thing'', ''list_remove'')
' || c);
  execute replace(d, a, '  elsif h.action in (''missing_yes'', ''missing_no'') then
    -- Two of one place were joined by a yes; those stay one, and wait together.
    insert into public.list_waiting (list_id, entity_id, user_id, how, ours, key, created_at)
      select (x ->> ''list_id'')::bigint, public.resolve_entity((x ->> ''entity_id'')::bigint), (x ->> ''user_id'')::uuid, x ->> ''how'', (x ->> ''ours'')::boolean, (x ->> ''key'')::uuid, (x ->> ''created_at'')::timestamptz
      from jsonb_array_elements(b -> ''waiting'') x where exists (select 1 from auth.users u where u.id = (x ->> ''user_id'')::uuid) on conflict do nothing;
    insert into public.list_members (list_id, entity_id, pinned) select distinct w.list_id, w.entity_id, true from public.list_waiting w
      where w.list_id = h.list_id and w.entity_id in (select public.resolve_entity((x ->> ''entity_id'')::bigint) from jsonb_array_elements(b -> ''waiting'') x)
      on conflict (list_id, entity_id) do update set excluded = false;
    if h.action = ''missing_yes'' then
      update public.entities set status = (b -> ''waiting'' -> 0 ->> ''status'')::public.entity_status where id = h.entity_id and status = ''active'';
      if not exists (select 1 from public.list_waiting w where w.list_id = h.list_id and w.entity_id = h.entity_id) then
        delete from public.list_members where list_id = h.list_id and entity_id = h.entity_id;
      end if;
    else delete from public.notices n where n.list_id = h.list_id and n.kind = ''left_off'' and n.seen_at is null
      and n.user_id in (select (x ->> ''user_id'')::uuid from jsonb_array_elements(b -> ''waiting'') x) and n.created_at >= h.created_at - interval ''1 minute'';
    end if;
    select array_agg((x ->> ''entity_id'')::bigint) into v_ids from jsonb_array_elements(b -> ''waiting'') x;
    perform public.refresh_entities(v_ids);
    perform public.count_list_sizes(array[h.list_id]);
' || a);
end $$;
