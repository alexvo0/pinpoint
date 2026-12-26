-- Logging something Pinpoint doesn't have, without putting it on a list, and a date, a note and photos for something spotted.

-- One new thing of somebody's own, or the one that place is already. The making part of put_on_own_list(), which now calls this.
create function public.own_thing(x jsonb, p_type int, out id bigint, out made boolean, out placed boolean)
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_name text := trim(coalesce(x ->> 'name', '')); v_lat float8 := (x ->> 'lat')::float8; v_lng float8 := (x ->> 'lng')::float8;
begin
  made := false; placed := false;
  if length(v_name) not between 1 and 200 then raise exception 'A name has 1 to 200 letters'; end if;
  if (v_lat is null) <> (v_lng is null) or not coalesce(v_lat between -90 and 90 and v_lng between -180 and 180, v_lat is null) then raise exception 'That place is not on the map'; end if;
  if length(x ->> 'address') > 200 or length(x ->> 'city') > 100 then raise exception 'That address is too long'; end if;
  if x ->> 'osm' !~ '^[NWR][0-9]{1,15}$' or x ->> 'overture' !~ '^[0-9a-f]{10}$' or length(x ->> 'kind') > 60 then raise exception 'Unknown place'; end if;
  if x ->> 'osm' is not null then
    select e.id into own_thing.id from public.entities e where e.attributes ->> 'osm' = x ->> 'osm' and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
        or e.status = 'unchecked' and e.canonical_name = v_name and abs(e.lat - v_lat) < 0.002 and abs(e.lng - v_lng) < 0.002)
      order by e.status = 'active' desc, e.created_by = v_me desc nulls last, e.id limit 1;
    id := public.resolve_entity(id);
  end if;
  if id is null and x ->> 'overture' is not null then
    select e.id into own_thing.id from public.entities e where e.attributes ? 'overture' and e.attributes ->> 'overture' = x ->> 'overture'
        and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
          or e.status = 'unchecked' and e.canonical_name = v_name and abs(e.lat - v_lat) < 0.002 and abs(e.lng - v_lng) < 0.002)
      order by e.status = 'active' desc, e.created_by = v_me desc nulls last, e.id limit 1;
    id := public.resolve_entity(id);
  end if;
  if id is not null then return; end if;
  insert into public.entities as e (entity_type_id, canonical_name, slug, source, status, created_by, lat, lng, attributes)
    values (p_type, v_name, public.slugify(v_name), 'pinpoint', 'draft', v_me, v_lat, v_lng,
      jsonb_strip_nulls(jsonb_build_object('address', nullif(trim(x ->> 'address'), ''), 'city', nullif(trim(x ->> 'city'), ''), 'osm', x ->> 'osm', 'overture', x ->> 'overture', 'kind', nullif(trim(x ->> 'kind'), ''))))
    returning e.id into own_thing.id;
  made := true;
  update public.entities e set natural_key = e.id::text where e.id = own_thing.id;
  insert into public.containment_edges (child_id, parent_id, kind)
    select own_thing.id, public.resolve_entity(c.id), 'geographic' from public.entities c where c.source = 'iso3166' and c.natural_key = upper(x ->> 'country');
  placed := found;
  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth) values (own_thing.id, own_thing.id, 'geographic', 0);
end $$;
revoke all on function public.own_thing(jsonb, int) from public, anon, authenticated;

create or replace function public.put_on_own_list(l lists, p_items jsonb, OUT added bigint[], OUT was_off jsonb, OUT made bigint[], OUT ids bigint[])
returns record language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_ids bigint[] := '{}'; v_notes text[] := '{}'; v_type int; v_ranked boolean; v_seen jsonb := '{}';
  x jsonb; v_id bigint; v_key text; v_placed bigint[]; v_new record;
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
      v_key := concat_ws('|', trim(x ->> 'name'), (x ->> 'lat')::float8, (x ->> 'lng')::float8);
      v_id := (v_seen ->> v_key)::bigint;
      if v_id is null then
        v_new := public.own_thing(x, coalesce((select t.id from public.entity_types t where t.key = public.addable_category(x ->> 'type') and t.key <> 'other' and t.merged_into_id is null
              and public.list_category(l.id) in ('other', 'artist')), v_type));
        v_id := v_new.id;
        if v_new.made then made := made || v_id; end if;
        if v_new.placed then v_placed := v_placed || v_id; end if;
      end if;
      v_seen := v_seen || jsonb_build_object(v_key, v_id);
    end if;
    v_ids := v_ids || v_id;
    v_notes := v_notes || nullif(trim(regexp_replace(x ->> 'note', '\s+', ' ', 'g')), '');
  end loop;
  ids := v_ids;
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

-- Logs something we don't have: it becomes a thing only its maker sees, on no list yet. Sent twice with one key it is there once.
-- `id` is the log to go on filling in; without one the place was there already, and logged before.
create function public.my_log_own(p_key uuid, p_item jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); was public.sent_logs; t record; v_sent jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  select * into was from public.sent_logs s where s.user_id = me and s.key = p_key;
  if found then
    return (select jsonb_build_object('entity', l.entity_id::text, 'id', l.id::text) from public.logs l where l.id = was.log_id and l.user_id = me);
  end if;
  -- What they added like this and took off again is no use to anybody.
  perform public.drop_unused((select jsonb_agg(e.id) from public.entities e where e.created_by = me and e.status = 'draft' and e.source = 'pinpoint' and e.created_at < now() - interval '1 day'
    and not exists (select 1 from public.logs l where l.entity_id = e.id) and not exists (select 1 from public.list_members m where m.entity_id = e.id)));
  if (select count(*) from public.entities where created_by = me and status in ('draft', 'unchecked')) >= 2000 then
    raise exception 'You have added a lot of new things already. Suggest them to us instead'; end if;
  t := public.own_thing(p_item, (select y.id from public.entity_types y
    where y.key = 'other' or y.key = public.addable_category(p_item ->> 'type') and y.merged_into_id is null order by y.key = 'other' limit 1));
  if t.placed then perform public.refresh_entities(array[t.id]); end if;
  if exists (select 1 from public.logs l where l.user_id = me and l.entity_id = t.id and l.status = 'logged') then return jsonb_build_object('entity', t.id::text); end if;
  v_sent := public.my_send_log(p_key, t.id);
  perform public.settle_added(array[t.id]);
  return jsonb_build_object('entity', t.id::text, 'id', v_sent ->> 'id');
end $$;
revoke all on function public.my_log_own(uuid, jsonb) from public, anon;
grant execute on function public.my_log_own(uuid, jsonb) to authenticated;

-- Search in the pop-up finds what somebody added and logged themselves, or they would add it again.
do $$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('public.my_log_things(text,double precision,double precision)'::regprocedure);
  for a, b in values
    ('where e.id = any (array(select public.search_candidates((select s from q)) where (select typed from mode))) and e.status = ''active''',
     'where e.id = any (array(
        select public.search_candidates((select s from q)) where (select typed from mode)
        union all
        select x.id from public.entities x where (select typed from mode) and x.created_by = (select id from me) and x.status in (''draft'', ''unchecked'')
          and (exists (select 1 from public.logs l where l.entity_id = x.id offset 0) or exists (select 1 from public.list_members lm where lm.entity_id = x.id and not lm.excluded offset 0))))
      and (e.status = ''active'' or e.created_by = (select id from me) and e.status in (''draft'', ''unchecked''))'),
    ('where p.list_id = lm.list_id and mp.entity_id = h.id))) as mine',
     'where p.list_id = lm.list_id and mp.entity_id = h.id)))
        or coalesce(e.created_by = (select id from me), false) and e.status in (''draft'', ''unchecked'') as mine'),
    ('      ''way'', wy.way,', '      ''own'', coalesce(e.created_by = (select id from me), false) and e.status in (''draft'', ''unchecked''), ''what'', e.attributes ->> ''kind'', ''city'', e.attributes ->> ''city'',
      ''way'', wy.way,')
  loop
    if strpos(d, a) = 0 then raise exception 'my_log_things has changed: %', a; end if;
    d := replace(d, a, b);
  end loop;
  execute d;
end $$;

-- Something spotted can have a date, a note and photos (Alex, 26 Dec 2026). It stays no log: only its owner ever sees it.
alter table public.way_ticks add column occurred_on date, add column occurred_precision public.date_precision not null default 'unknown', add column note text check (length(note) <= 2000);
grant update (occurred_on, occurred_precision, note) on public.way_ticks to authenticated;

create table public.way_photos (
  id bigint generated by default as identity primary key,
  user_id uuid not null default auth.uid(),
  entity_id bigint not null,
  way text not null,
  storage_path text not null unique,
  width int, height int, position int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (user_id, way, entity_id) references public.way_ticks (user_id, way, entity_id) on update cascade on delete cascade,
  check (split_part(storage_path, '/', 1) = user_id::text)
);
create index way_photos_tick_idx on public.way_photos (user_id, way, entity_id, position);
alter table public.way_photos enable row level security;
create policy "own way photos" on public.way_photos for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.way_photos from public, anon, authenticated;
grant select, insert, delete on public.way_photos to authenticated;

-- Your tick of this way with what was filled in, also when the thing was joined with another since. `thing` is the one it stands at.
create function public.my_way_tick(p_entity bigint, p_way text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('thing', w.entity_id::text, 'occurred_on', w.occurred_on, 'occurred_precision', w.occurred_precision, 'note', w.note, 'created_at', w.created_at,
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id::text, 'path', p.storage_path) order by p.position, p.id), '[]')
      from public.way_photos p where p.user_id = w.user_id and p.way = w.way and p.entity_id = w.entity_id))
  from public.way_ticks w
  where w.user_id = (select auth.uid()) and w.way = p_way
    and (w.entity_id = p_entity or w.entity_id in (select m.merged_id from public.entity_merges m where m.surviving_id = p_entity and m.unmerged_at is null))
  order by w.entity_id = p_entity desc, w.created_at limit 1;
$$;

-- The details of such a tick, all of them at once. False: it isn't ticked.
create function public.my_way_details(p_entity bigint, p_way text, p_log jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.way_ticks w set occurred_on = (p_log ->> 'on')::date, occurred_precision = coalesce(p_log ->> 'precision', 'unknown')::public.date_precision, note = nullif(p_log ->> 'note', '')
    where w.user_id = auth.uid() and w.way = p_way and w.entity_id = (public.my_way_tick(p_entity, p_way) ->> 'thing')::bigint;
  return found;
end $$;
revoke all on function public.my_way_tick(bigint, text), public.my_way_details(bigint, text, jsonb) from public, anon;
grant execute on function public.my_way_tick(bigint, text), public.my_way_details(bigint, text, jsonb) to authenticated;

-- A tick that waited for a connection brings its details along.
do $$
declare d text := pg_get_functiondef('public.my_send_log(uuid,bigint,jsonb,timestamptz,text)'::regprocedure); a text := 'perform public.my_tick_way(p_entity, p_way, true);';
begin
  if strpos(d, a) = 0 then raise exception 'my_send_log has changed'; end if;
  execute replace(d, a, a || '
    if p_log is not null and p_way = ''spotted'' then perform public.my_way_details(p_entity, p_way, p_log); end if;');
end $$;
