-- A file goes straight into a list of ours when we recognise what it is of: you follow that list, new names count for you at
-- once and wait in the back-end for everybody else (Alex, 29 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── Which lists ──────────────────────────────────────────────────────────────────────────────
-- A list of ours that takes names we don't know: a catalogue of works or people (Musicals), or one of places that takes missing
-- ones. Countries, World Heritage and prize winners take nothing, and Cities neither: we know them all.
create function public.takes_new(p_list bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
    where l.id = p_list and l.owner_id is null and l.left_at is null and l.visibility = 'public' and l.yours_first and (l.takes_missing or t.primitive <> 'place'))
$$;

-- Our lists of these kinds, with how many of these things are on each: the app picks the one a file goes to. Without kinds: all our
-- catalogues, to choose another one.
create function public.my_import_lists(p_ids bigint[], p_types text[]) returns jsonb
language sql stable set search_path = '' as $$
  with ours as materialized (
    select l.id, l.name, l.slug, l.icon, l.hue, l.yours_first, l.city_id, t.key, t.ways, coalesce(g.key, u.key) as under
    from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
    left join public.entity_types g on g.id = l.category_id left join public.entity_types u on u.id = t.shown_under_id
    where l.owner_id is null and l.left_at is null and l.is_official and l.visibility = 'public' and l.derived_from_entity_id is null and (t.key = any (p_types) or p_types is null and l.yours_first)
  ), hits as (
    select m.list_id, count(*)::int as n from public.list_members m
    where m.entity_id = any (p_ids[1:5000]) and not m.excluded and m.list_id in (select o.id from ours o) group by 1
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', o.id::text, 'name', o.name, 'slug', o.slug, 'icon', o.icon, 'hue', o.hue, 'type', o.key, 'under', o.under,
      'all', nullif(o.yours_first, false), 'city', nullif(o.city_id is not null, false), 'takes', nullif(public.takes_new(o.id), false), 'ways', o.ways,
      'n', coalesce(h.n, 0), 'size', coalesce(z.members, 0), 'followed', nullif(f.list_id is not null, false), 'way', f.way)) order by coalesce(h.n, 0) desc, o.id), '[]')
  from ours o left join hits h on h.list_id = o.id left join public.list_sizes z on z.list_id = o.id
  left join public.list_follows f on f.list_id = o.id and f.user_id = (select auth.uid())
$$;
revoke all on function public.takes_new(bigint), public.my_import_lists(bigint[], text[]) from public, anon, authenticated;
grant execute on function public.takes_new(bigint), public.my_import_lists(bigint[], text[]) to authenticated;

-- ── Bringing them in ─────────────────────────────────────────────────────────────────────────
alter table public.list_waiting drop constraint list_waiting_how_check;
alter table public.list_waiting add constraint list_waiting_how_check check (how in ('source', 'map', 'here', 'pin', 'address', 'file'));

-- What an import changed, so Undo can put it back. Gone after a day.
create table public.imports (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  list_id bigint not null references public.lists (id) on delete cascade,
  before jsonb not null default '{"logs": [], "with": [], "ways": []}',
  things bigint[] not null default '{}',
  made bigint[] not null default '{}',
  followed bigint[] not null default '{}',
  created_at timestamptz not null default now(),
  done_at timestamptz not null default now()
);
create index imports_user_idx on public.imports (user_id, created_at);
alter table public.imports enable row level security;
revoke all on public.imports from public, anon, authenticated;

-- A log without a date gets the date and stars of the file and keeps what it had, such as the seat. It became a second visit
-- when anything stood in it (Alex's Cabaret and Back to the Future, 29 Dec 2026).
select pg_temp.put_in('public.my_log_many(jsonb)', $a$(g.once or l.occurred_on is null and (l.rating is null or l.rating = g.stars) and coalesce(l.note, '') = '' and l.fields - 'saw' = '{}')$a$, $a$(g.once or l.occurred_on is null)$a$);
select pg_temp.put_in('public.my_log_many(jsonb)', $a$update public.logs set status = 'logged', rating = coalesce(rating, g.stars),$a$,
  $a$update public.logs set status = 'logged', rating = case when occurred_on is null then coalesce(g.stars, rating) else coalesce(rating, g.stars) end,$a$);

-- p_items: [{id} or {name, type?, lat, lng, country, city, address}, with logs as in my_bring_in() and a note]. One without logs is
-- for later. A long file comes in parts with the same key. p_way: what somebody tracks on a list of cars or race tracks.
-- p_also: other lists of ours that these are on (the plays in a file of musicals), to follow as well.
create function public.my_import(p_key uuid, p_list bigint, p_items jsonb, p_way text default null, p_also bigint[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.lists; v_type int; v_ways text[]; v_place boolean; v_ids bigint[] := '{}'; v_made bigint[] := '{}'; v_new bigint[] := '{}';
  i record; t record; v_id bigint; v_kind int; v_city bigint; v_rows jsonb; v_list bigint; v_room int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 500 then raise exception 'At most 500 at a time'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  select * into l from public.lists x where x.id = p_list and x.owner_id is null and x.left_at is null and x.is_official and x.visibility = 'public';
  if l.id is null then raise exception 'That list is not there any more'; end if;
  select y.id, y.ways, y.primitive = 'place' into v_type, v_ways, v_place from public.catalogues c join public.entity_types y on y.id = c.entity_type_id where c.id = l.catalogue_id;
  if p_way is not null and p_way is distinct from v_ways[2] then raise exception 'That can''t be tracked on this list'; end if;
  delete from public.imports where user_id = me and created_at < now() - interval '1 day';
  insert into public.imports (id, user_id, list_id) values (p_key, me, l.id) on conflict (id) do nothing;
  if not exists (select 1 from public.imports where id = p_key and user_id = me and list_id = l.id) then raise exception 'Start again with this file'; end if;
  v_room := 2000 - (select count(*) from public.entities where created_by = me and status in ('draft', 'unchecked'));

  for i in select x.item, x.nr from jsonb_array_elements(p_items) with ordinality x(item, nr) order by x.nr loop
    v_id := null;
    if i.item ->> 'id' is not null then
      select e.id into v_id from public.entities e where e.id = public.resolve_entity((i.item ->> 'id')::bigint) and (e.status = 'active' or e.status = 'unchecked' or e.status = 'draft' and e.created_by = me);
    else
      if not public.takes_new(l.id) then raise exception '% takes nothing new', l.name; end if;
      -- A play in a file of musicals stays a play; anything else is what the list is of.
      select k.id into v_kind from public.entity_types k join public.entity_types o on o.id = v_type
        where k.key = i.item ->> 'type' and k.primitive = o.primitive and coalesce(k.shown_under_id, k.id) = coalesce(o.shown_under_id, o.id) and k.merged_into_id is null;
      -- The same file again: a name they added here before is that thing.
      select w.entity_id into v_id from public.list_waiting w join public.entities e on e.id = w.entity_id
        where w.user_id = me and w.list_id = l.id and public.f_unaccent(e.canonical_name) = public.f_unaccent(trim(i.item ->> 'name'))
          and (i.item ->> 'lat' is null or e.lat is null or abs(e.lat - (i.item ->> 'lat')::float8) < 0.002 and abs(e.lng - (i.item ->> 'lng')::float8) < 0.002) limit 1;
      if v_id is null then
        if v_room <= 0 then raise exception 'You have added a lot of new things already. Suggest them to us instead'; end if;
        t := public.own_thing(i.item - 'kind', coalesce(v_kind, v_type));
        v_id := t.id;
        if t.made then
          v_room := v_room - 1; v_made := v_made || v_id;
          if v_place then
            v_city := public.city_for_new(l.id, v_id, i.item ->> 'city');
            insert into public.containment_edges (child_id, parent_id, kind) select v_id, v_city, 'geographic' where v_city is not null on conflict do nothing;
          end if;
        end if;
        if not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = v_id and not m.excluded
            and not exists (select 1 from public.list_waiting w where w.list_id = l.id and w.entity_id = v_id)) then
          v_new := v_new || v_id;
        end if;
      end if;
    end if;
    v_ids := v_ids || v_id;
  end loop;

  -- An admin's own waits as well: a file is too much to have looked at.
  insert into public.list_waiting (list_id, entity_id, user_id, how, key) select l.id, x, me, 'file', gen_random_uuid() from (select distinct unnest(v_new) as x) n on conflict (list_id, entity_id, user_id) do nothing;
  insert into public.list_members as m (list_id, entity_id, pinned) select distinct l.id, x, true from unnest(v_new) x
    on conflict (list_id, entity_id) do update set excluded = false, pinned = true where m.excluded;
  if v_new <> '{}' then perform public.refresh_entities(v_new); end if;

  -- As it was, before anything of theirs changes.
  update public.imports p set things = p.things || v_ids, made = p.made || v_made, done_at = now(), before = jsonb_build_object(
      'logs', p.before -> 'logs' || coalesce((select jsonb_agg(to_jsonb(g)) from public.logs g where g.user_id = me and g.entity_id = any (v_ids) and g.entity_id <> all (p.things)), '[]'),
      'with', p.before -> 'with' || coalesce((select jsonb_agg(distinct x.log_id) from public.logs g join public.log_companions x on x.log_id = g.id where g.user_id = me and g.entity_id = any (v_ids) and g.entity_id <> all (p.things)), '[]'),
      'ways', p.before -> 'ways' || coalesce((select jsonb_agg(to_jsonb(g)) from public.way_ticks g where g.user_id = me and g.entity_id = any (v_ids) and g.entity_id <> all (p.things)), '[]'))
    where p.id = p_key;

  select coalesce(jsonb_agg(j.log || jsonb_build_object('entity', v_ids[x.nr], 'note', x.item ->> 'note') order by x.nr), '[]') into v_rows
    from jsonb_array_elements(p_items) with ordinality x(item, nr), jsonb_array_elements(case when jsonb_typeof(x.item -> 'logs') = 'array' then x.item -> 'logs' else '[]' end) j(log)
    where v_ids[x.nr] is not null and public.is_plain_log(j.log);
  if p_way is not null then
    insert into public.way_ticks as w (user_id, entity_id, way, occurred_on, occurred_precision, note)
      select distinct on (r ->> 'entity') me, (r ->> 'entity')::bigint, p_way, (r ->> 'on')::date, case when r ->> 'on' is null then 'unknown' else coalesce(r ->> 'precision', 'day') end::public.date_precision, nullif(left(trim(r ->> 'note'), 2000), '')
      from jsonb_array_elements(v_rows) r order by r ->> 'entity', r ->> 'on' desc nulls last
      on conflict (user_id, way, entity_id) do update set note = coalesce(w.note, excluded.note),
        occurred_precision = case when w.occurred_on is null then excluded.occurred_precision else w.occurred_precision end, occurred_on = coalesce(w.occurred_on, excluded.occurred_on);
  end if;
  -- Driving on a track is a visit too; a car they spotted is no log.
  if v_rows <> '[]' and p_way is distinct from 'spotted' then
    perform public.my_log_many(v_rows);
    update public.logs g set note = n.note, updated_at = now()
      from (select distinct on (r ->> 'entity') (r ->> 'entity')::bigint as thing, left(trim(r ->> 'note'), 2000) as note from jsonb_array_elements(v_rows) r where trim(r ->> 'note') <> '' order by r ->> 'entity') n
      where g.id = (select max(o.id) from public.logs o where o.user_id = me and o.entity_id = n.thing and o.status = 'logged') and coalesce(g.note, '') = '';
  end if;
  insert into public.logs (user_id, entity_id, status)
    select distinct me, v_ids[x.nr], 'wishlisted'::public.log_status from jsonb_array_elements(p_items) with ordinality x(item, nr)
    where v_ids[x.nr] is not null and (jsonb_typeof(x.item -> 'logs') <> 'array' or x.item -> 'logs' is null or x.item -> 'logs' = '[]')
      and not exists (select 1 from public.logs g where g.user_id = me and g.entity_id = v_ids[x.nr])
      and not exists (select 1 from public.way_ticks g where g.user_id = me and g.entity_id = v_ids[x.nr]);

  -- Following it already changes nothing.
  foreach v_list in array array[l.id] || coalesce(p_also, '{}') loop
    insert into public.list_follows (user_id, list_id, whole, position, way)
      select me, o.id, true, coalesce((select max(position) + 1 from public.list_follows where user_id = me), 0), case when o.id = l.id then p_way end
      from public.lists o where o.id = v_list and o.owner_id is null and o.is_official and o.visibility = 'public' on conflict (user_id, list_id) do nothing;
    if found then update public.imports set followed = followed || v_list where id = p_key; end if;
  end loop;
  return jsonb_build_object('n', (select count(distinct x) from unnest(v_ids) x where x is not null), 'new', cardinality(v_new));
end $$;

-- Takes an import back: logs it made, what it filled in, the names it added and the lists it followed. What somebody changed
-- themselves after it stays.
create function public.my_undo_import(p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.imports;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  delete from public.imports where id = p_key and user_id = me returning * into p;
  if p.id is null then raise exception 'This can''t be undone any more'; end if;
  delete from public.logs g where g.user_id = me and g.entity_id = any (p.things) and g.updated_at <= p.done_at and g.created_at >= p.created_at
    and not p.before -> 'logs' @> jsonb_build_array(jsonb_build_object('id', g.id));
  delete from public.log_companions c using public.logs g where g.id = c.log_id and g.user_id = me and g.entity_id = any (p.things) and g.updated_at <= p.done_at
    and g.updated_at >= p.created_at and p.before -> 'logs' @> jsonb_build_array(jsonb_build_object('id', g.id)) and not p.before -> 'with' @> to_jsonb(g.id);
  update public.logs g set status = o.status, rating = o.rating, note = o.note, fields = o.fields, occurred_on = o.occurred_on, occurred_precision = o.occurred_precision, updated_at = o.updated_at
    from jsonb_populate_recordset(null::public.logs, p.before -> 'logs') o where g.id = o.id and g.user_id = me and g.updated_at <= p.done_at and g.updated_at >= p.created_at;
  insert into public.logs overriding system value select o.* from jsonb_populate_recordset(null::public.logs, p.before -> 'logs') o
    where o.user_id = me and o.status = 'wishlisted' and not exists (select 1 from public.logs g where g.user_id = me and g.entity_id = o.entity_id) on conflict do nothing;
  delete from public.way_ticks w where w.user_id = me and w.entity_id = any (p.things) and w.created_at between p.created_at and p.done_at
    and not p.before -> 'ways' @> jsonb_build_array(jsonb_build_object('entity_id', w.entity_id, 'way', w.way));
  update public.way_ticks w set occurred_on = o.occurred_on, occurred_precision = o.occurred_precision, note = o.note
    from jsonb_populate_recordset(null::public.way_ticks, p.before -> 'ways') o where w.user_id = me and o.user_id = me and w.entity_id = o.entity_id and w.way = o.way;
  -- A name that was approved or logged by somebody else in between is no longer theirs to take away.
  with gone as (delete from public.list_waiting w where w.user_id = me and w.list_id = p.list_id and w.entity_id = any (p.made)
      and not exists (select 1 from public.logs g where g.user_id = me and g.entity_id = w.entity_id) returning w.entity_id)
  delete from public.list_members m using gone where m.list_id = p.list_id and m.entity_id = gone.entity_id
    and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id and w.user_id <> me);
  perform public.drop_unused(to_jsonb(p.made));
  delete from public.list_follows where user_id = me and list_id = any (p.followed);
end $$;
revoke all on function public.my_import(uuid, bigint, jsonb, text, bigint[]), public.my_undo_import(uuid) from public, anon, authenticated;
grant execute on function public.my_import(uuid, bigint, jsonb, text, bigint[]), public.my_undo_import(uuid) to authenticated;

-- Names that stand in our files (films, artists), many at once: each becomes a thing like one that is picked. Null where the
-- mark isn't right.
create function public.my_take_names(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_out jsonb := '[]';
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then raise exception 'At most 100 at a time'; end if;
  for r in select x.v from jsonb_array_elements(p_rows) with ordinality x(v, o) order by x.o loop
    begin
      v_out := v_out || jsonb_build_array(public.my_take_name((r.v ->> 0)::int, (r.v ->> 4)::smallint, r.v ->> 1, r.v ->> 2, (r.v ->> 3)::smallint, r.v ->> 6));
    exception when raise_exception then v_out := v_out || 'null'::jsonb;
    end;
  end loop;
  return v_out;
end $$;
revoke all on function public.my_take_names(jsonb) from public, anon, authenticated;
grant execute on function public.my_take_names(jsonb) to authenticated;

-- ── The back-end: names without a place, as a table per list ─────────────────────────────────
-- What Wikidata says about a name that waits, so it is looked up once. Only the name went out.
create table public.new_name_looks (
  type_id int not null references public.entity_types (id) on delete cascade,
  name text not null,
  found jsonb,
  looked_at timestamptz not null default now(),
  primary key (type_id, name)
);
alter table public.new_name_looks enable row level security;
revoke all on public.new_name_looks from public, anon, authenticated;

-- The missing places are one at a time on the map; without a spot there is nothing to check.
select pg_temp.put_in('public.admin_missing()', 'join public.entities e on e.id = w.entity_id
      where', 'join public.entities e on e.id = w.entity_id and e.geog is not null
      where');

-- Two people with the same name are one row. Never who, when or how many stars. At most 200 per person at once, the oldest.
create function public.admin_new_names() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (
    with w as materialized (
      select x.* from (
        select w.list_id, w.entity_id, w.user_id, w.created_at, e.canonical_name, e.entity_type_id, public.f_unaccent(e.canonical_name) as key,
          row_number() over (partition by w.user_id order by w.created_at, w.entity_id) as nr
        from public.list_waiting w join public.entities e on e.id = w.entity_id and e.geog is null join public.entity_types t on t.id = e.entity_type_id and t.primitive <> 'place'
        where exists (select 1 from public.log_reach g where g.user_id = w.user_id and g.entity_id = w.entity_id and g.status = 'logged' offset 0)
          or exists (select 1 from public.way_ticks g where g.user_id = w.user_id and g.entity_id = w.entity_id offset 0)) x
      where x.nr <= 200
    ), one as materialized (
      select list_id, entity_type_id, key, min(canonical_name) as name, count(distinct user_id)::int as people, min(created_at) as at, jsonb_agg(distinct entity_id::text) as things
      from w group by 1, 2, 3 order by min(created_at), 3 limit 300
    )
    select coalesce(jsonb_agg(jsonb_build_object('list', l.name, 'list_id', l.id::text, 'type', t.key, 'name', o.name, 'people', o.people, 'things', o.things,
        'looked', k.type_id is not null, 'found', k.found,
        -- Ours that it may be: the one Wikidata names, else a name that comes close. Of the kinds of one category (musicals, plays).
        'same', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id::text, 'name', s.canonical_name, 'type', s.key, 'sure', s.sure) order by s.sure desc, s.sim desc, s.id), '[]') from (
          select e.id, e.canonical_name, y.key, bool_or(c.sure) as sure, extensions.similarity(o.key, public.f_unaccent(e.canonical_name)) as sim
          from (select public.title_thing(substr(k.found ->> 'qid', 2)::int) as id, true as sure
            union all (select c.id, false from public.entities c where public.f_unaccent(c.canonical_name) operator(extensions.%) o.key and c.status = 'active'
              and c.entity_type_id in (select a.id from public.entity_types a where a.primitive = t.primitive and coalesce(a.shown_under_id, a.id) = coalesce(t.shown_under_id, t.id)) offset 0)) c
          join public.entities e on e.id = c.id and e.status = 'active' join public.entity_types y on y.id = e.entity_type_id
          group by e.id, y.key
          order by sure desc, sim desc, e.id limit 3) s)) order by l.name, o.at, o.key), '[]')
    from one o join public.lists l on l.id = o.list_id join public.entity_types t on t.id = o.entity_type_id
    left join public.new_name_looks k on k.type_id = o.entity_type_id and k.name = o.key);
end $$;

-- Where a name can go instead: our lists that take names, and of which kind they are.
create function public.admin_name_lists() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'type', t.key) order by l.name), '[]')
    from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id where t.primitive <> 'place' and public.takes_new(l.id));
end $$;

-- [{type, name, found: {qid, type, name, year} or null}]
create function public.admin_note_looks(p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  insert into public.new_name_looks as k (type_id, name, found)
    select t.id, public.f_unaccent(left(trim(x ->> 'name'), 200)), nullif(x -> 'found', 'null') from jsonb_array_elements(p_rows) x join public.entity_types t on t.key = x ->> 'type'
    where x -> 'found' ->> 'qid' is null or x -> 'found' ->> 'qid' ~ '^Q[1-9][0-9]{0,8}$'
    on conflict (type_id, name) do update set found = excluded.found, looked_at = now();
  delete from public.new_name_looks where looked_at < now() - interval '90 days';
end $$;

alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check check (kind in ('approved', 'declined', 'taken_down', 'followers', 'suggested', 'joined', 'invited', 'used', 'not_used', 'given', 'visual', 'left_off', 'moved'));

-- "We have it" can be undone in full: the ones that waited wait again.
select pg_temp.put_in('public.admin_settle_missing(bigint,bigint[],text,bigint,text)', 'foreach v_id in array p_things loop v_edit := public.merge_into(v_id, p_into); end loop;',
  $a$foreach v_id in array p_things loop
      v_edit := public.merge_into(v_id, p_into);
      update public.catalogue_edits set before = before || jsonb_build_object('waited', (select jsonb_agg(x) from jsonb_array_elements(v_was) x where (x ->> 'entity_id')::bigint = v_id)) where id = v_edit;
    end loop;$a$);
create function public.wait_again(p_rows jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.list_waiting (list_id, entity_id, user_id, how, ours, key, created_at)
    select (x ->> 'list_id')::bigint, public.resolve_entity((x ->> 'entity_id')::bigint), (x ->> 'user_id')::uuid, x ->> 'how', (x ->> 'ours')::boolean, (x ->> 'key')::uuid, (x ->> 'created_at')::timestamptz
    from jsonb_array_elements(p_rows) x where exists (select 1 from auth.users u where u.id = (x ->> 'user_id')::uuid) on conflict do nothing;
  insert into public.list_members (list_id, entity_id, pinned) select distinct w.list_id, w.entity_id, true from public.list_waiting w join jsonb_array_elements(p_rows) x
      on w.list_id = (x ->> 'list_id')::bigint and w.entity_id = public.resolve_entity((x ->> 'entity_id')::bigint)
    on conflict (list_id, entity_id) do update set excluded = false;
$$;
select pg_temp.put_in('public.admin_undo(bigint)', $a$    perform public.undo_merge_rest(v_from, h.entity_id, b);
$a$, $a$    perform public.undo_merge_rest(v_from, h.entity_id, b);
    if jsonb_typeof(b -> 'waited') = 'array' then perform public.wait_again(b -> 'waited'); end if;
$a$);
select pg_temp.put_in('public.admin_undo(bigint)', $a$  elsif h.action in ('missing_yes', 'missing_no') then
$a$, $a$  elsif h.action = 'missing_moved' then
    delete from public.list_members where list_id = h.list_id and entity_id = h.entity_id;
    update public.entities set entity_type_id = (b ->> 'type')::int, status = (b ->> 'status')::public.entity_status where id = h.entity_id;
    perform public.wait_again(b -> 'waiting');
    delete from public.notices n where n.list_id = h.list_id and n.kind = 'moved' and n.thing = h.title and n.seen_at is null and n.created_at >= h.created_at - interval '1 minute';
    perform public.refresh_entities(array[h.entity_id]);
    perform public.count_list_sizes(array[h.list_id]);
  elsif h.action in ('missing_yes', 'missing_no') then
$a$);
select pg_temp.put_in('public.admin_undo(bigint)', $a$n.action in ('missing_yes', 'missing_no', 'edit_entity', 'merge', 'remove_thing', 'list_remove')
$a$, $a$n.action in ('missing_yes', 'missing_no', 'missing_moved', 'edit_entity', 'merge', 'remove_thing', 'list_remove')
        when h.action = 'missing_moved' then n.entity_id = h.entity_id and n.action in ('missing_yes', 'missing_no', 'missing_moved', 'edit_entity', 'merge', 'remove_thing', 'list_remove')
$a$);

-- Many answers at once: [{list, things, answer, into, found, reason}]. add: on the list, by the name and number of Wikidata when
-- it was found. have: `into` is ours. move: `into` is another list of ours. leave: it stays theirs, and they read that.
create function public.admin_settle_names(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_list bigint; v_things bigint[]; v_into bigint; v_first bigint; v_id bigint; v_name text; v_was jsonb; v_to public.lists; v_type int; v_had int; v_status text;
  v_edits bigint[] := '{}'; v_mine bigint[]; v_failed jsonb := '[]'; v_qid text; v_ours bigint; v_word text; v_from text;
begin
  perform public.require_admin();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 300 then raise exception 'Nothing to save'; end if;
  for r in select x.v, x.o - 1 as i from jsonb_array_elements(p_rows) with ordinality x(v, o) order by x.o loop
    begin
      v_mine := '{}'; v_list := (r.v ->> 'list')::bigint; v_into := (r.v ->> 'into')::bigint; v_qid := r.v -> 'found' ->> 'qid';
      select array_agg(x::bigint order by x::bigint) into v_things from jsonb_array_elements_text(r.v -> 'things') x;
      select min(w.entity_id) into v_first from public.list_waiting w where w.list_id = v_list and w.entity_id = any (v_things);
      if v_first is null then raise exception 'Someone decided on this one already'; end if;
      select canonical_name, entity_type_id, status::text into v_name, v_had, v_status from public.entities where id = v_first;
      if r.v ->> 'answer' in ('add', 'move') and v_qid ~ '^Q[1-9][0-9]{0,8}$' then
        -- What Wikidata found is ours already: then it is that one.
        v_ours := public.title_thing(substr(v_qid, 2)::int);
        if v_ours is not null and v_ours <> v_first then raise exception '% is on here already', v_name; end if;
        update public.entities set source = 'wikidata', natural_key = v_qid, source_ref = 'https://www.wikidata.org/wiki/' || v_qid,
            canonical_name = coalesce(nullif(left(trim(r.v -> 'found' ->> 'name'), 200), ''), canonical_name),
            attributes = attributes || jsonb_strip_nulls(jsonb_build_object('wikidata', v_qid, case when r.v -> 'found' ->> 'type' in ('musical', 'play') then 'first_year' else 'year' end, (r.v -> 'found' ->> 'year')::int))
          where id = v_first;
        -- The next file with those words finds it.
        insert into public.entity_aliases (entity_id, alias, source) select v_first, v_name, 'pinpoint' from public.entities e where e.id = v_first and lower(e.canonical_name) <> lower(v_name) on conflict do nothing;
      end if;
      case r.v ->> 'answer'
      when 'add' then v_mine := array[public.admin_settle_missing(v_list, v_things, 'yes')];
      when 'have' then
        foreach v_id in array v_things loop v_mine := v_mine || public.admin_settle_missing(v_list, array[v_id], 'have', v_into); end loop;
      when 'leave' then v_mine := array[public.admin_settle_missing(v_list, v_things, 'no', null, coalesce(nullif(trim(r.v ->> 'reason'), ''), 'We couldn''t find it'))];
      when 'move' then
        select * into v_to from public.lists where id = v_into;
        if v_to.id is null or v_to.id = v_list or not public.takes_new(v_to.id) then raise exception 'Pick another list'; end if;
        select c.entity_type_id, lower(t.name) into v_type, v_word from public.catalogues c join public.entity_types t on t.id = c.entity_type_id where c.id = v_to.catalogue_id;
        select name into v_from from public.lists where id = v_list;
        select jsonb_agg(to_jsonb(w)) into v_was from public.list_waiting w where w.list_id = v_list and w.entity_id = any (v_things);
        delete from public.list_waiting where list_id = v_list and entity_id = any (v_things);
        delete from public.list_members where list_id = v_list and entity_id = any (v_things);
        foreach v_id in array v_things loop if v_id <> v_first then perform public.merge_into(v_id, v_first); end if; end loop;
        update public.entities set entity_type_id = v_type, status = 'active' where id = v_first;
        select canonical_name into v_name from public.entities where id = v_first;
        insert into public.list_members (list_id, entity_id, pinned) values (v_to.id, v_first, true) on conflict (list_id, entity_id) do update set excluded = false, pinned = true;
        perform public.refresh_entities(v_things);
        perform public.count_list_sizes(array[v_list, v_to.id]);
        insert into public.notices (user_id, list_id, kind, reason, thing)
          select distinct (x ->> 'user_id')::uuid, v_to.id, 'moved', case when v_type = v_had then 'It doesn''t count for ' || v_from
            else 'It''s ' || case when v_word ~ '^[aeiou]' then 'an ' else 'a ' end || v_word || ', so it doesn''t count for ' || v_from end, v_name from jsonb_array_elements(v_was) x;
        v_mine := array[public.note_edit('missing_moved', v_first, v_to.id, v_name, 'Put on ' || v_to.name || ', not on ' || v_from, jsonb_build_object('waiting', v_was, 'type', v_had, 'status', v_status))];
      else raise exception 'Choose what it is first';
      end case;
      v_edits := v_edits || v_mine;
    exception when raise_exception or unique_violation then
      v_failed := v_failed || jsonb_build_object('i', r.i, 'error', case when sqlstate = '23505' then v_name || ' is on here already' else sqlerrm end);
    end;
  end loop;
  return jsonb_build_object('edits', (select coalesce(jsonb_agg(x::text), '[]') from unnest(v_edits) x), 'failed', v_failed);
end $$;
revoke all on function public.admin_new_names(), public.admin_name_lists(), public.admin_note_looks(jsonb), public.admin_settle_names(jsonb), public.wait_again(jsonb) from public, anon, authenticated;
grant execute on function public.admin_new_names(), public.admin_name_lists(), public.admin_note_looks(jsonb), public.admin_settle_names(jsonb) to authenticated;

select pg_temp.put_in('public.health_area(text)', '''my_add_missing'')', '''my_add_missing'', ''my_import'', ''my_undo_import'', ''my_import_lists'', ''my_take_names'')');

-- ── Musicals is a catalogue, and what stood on it is a list of its own ───────────────────────
-- Otherwise everybody's total grows with each file somebody brings in. Who follows Musicals keeps doing so.
do $$
declare v_old public.lists; v_cat int; v_new bigint; v_ids bigint[];
begin
  select * into v_old from public.lists where slug = 'musicals' and owner_id is null and is_official and not yours_first;
  if v_old.id is null then return; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class, completability, attribution, licence, source_url, last_synced_at)
    select 'best_known_musicals', 'Best known musicals', entity_type_id, size_class, completability, attribution, licence, source_url, last_synced_at from public.catalogues where id = v_old.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility, is_official, words, icon, hue)
    values (v_cat, 'Best known musicals', 'best-known-musicals', v_old.kind, v_old.visibility, true, v_old.words, v_old.icon, v_old.hue) returning id into v_new;
  -- Without what the back-end put on it since: that belongs to the catalogue.
  insert into public.list_members (list_id, entity_id, ordinal, rank)
    select v_new, m.entity_id, m.ordinal, m.rank from public.list_members m where m.list_id = v_old.id and not m.excluded
      and not exists (select 1 from public.list_draft_things d join public.list_drafts f on f.id = d.draft_id where f.list_id = v_old.id and f.kind = 'update' and d.entity_id = m.entity_id and d.change = 'new');
  insert into public.list_themes select (jsonb_populate_record(t, jsonb_build_object('list_id', v_new))).* from public.list_themes t where t.list_id = v_old.id;
  update public.lists set yours_first = true, show_total = null where id = v_old.id;
  select array_agg(entity_id) into v_ids from public.list_members where list_id = v_new;
  if v_ids is not null then perform public.refresh_entities(v_ids); end if;
  perform public.count_list_sizes(array[v_old.id, v_new]);
end $$;
