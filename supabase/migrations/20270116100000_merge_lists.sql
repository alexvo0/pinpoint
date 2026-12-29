-- A list somebody made goes into one of ours, or into another one of their own (Alex, 29 Dec 2026: "maybe add an option in list
-- settings to merge it with another list"). Logs belong to the things, so they don't move: the other list shows them too.
set lock_timeout = '8s';

-- What Undo and "Bring back" need. `saved` is the old list as it was, for thirty days; the row itself stays, because old links to
-- the list lead to the one it went into.
create table public.list_merges (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  list_id bigint not null,
  into_list bigint not null references public.lists (id) on delete cascade,
  lists bigint[] not null,
  name text not null,
  slug text not null,
  addresses text[] not null default '{}',
  -- Others could open it, so its links lead on for them as well.
  open boolean not null,
  -- gone: nothing stayed on it. moved: what went off it, when something did stay.
  gone boolean not null default false,
  moved bigint[] not null default '{}',
  imports uuid[] not null default '{}',
  saved jsonb,
  before jsonb not null default '{}',
  -- [{path, width, height, log or list and thing, to}]: files that get a copy with a log or the other list; `to` is that copy.
  photos jsonb not null default '[]',
  merged_at timestamptz not null default now()
);
create index list_merges_user on public.list_merges (user_id);
create index list_merges_into on public.list_merges (into_list);
create index list_merges_slug on public.list_merges (slug) where gone;
alter table public.list_merges enable row level security;
revoke all on public.list_merges from public, anon, authenticated;

-- The line "Merge with Musicals" was closed, or the list was merged and kept.
alter table public.user_list_settings add column merge_asked boolean not null default false;

-- ── The old list, kept ───────────────────────────────────────────────────────────────────────
-- In this order they go back.
create function public.list_tables() returns text[] language sql immutable set search_path = '' as $$
  select '{list_members,list_photos,list_log_fields,list_themes,list_added,list_addresses,list_links,list_follows,user_list_settings,list_part_choices,list_fact_pins,list_tick_exceptions,list_looked,list_copies,list_days,list_ideas,list_changes,suggestions,notices}'::text[]
$$;
create function public.save_list(l public.lists) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t text; v_rows jsonb; v_out jsonb := '{}';
begin
  foreach t in array public.list_tables() loop
    execute format('select jsonb_agg(to_jsonb(x)) from public.%I x where x.list_id = $1', t) into v_rows using l.id;
    if v_rows is not null then v_out := v_out || jsonb_build_object(t, v_rows); end if;
  end loop;
  return jsonb_build_object('list', to_jsonb(l), 'catalogue', (select to_jsonb(c) from public.catalogues c where c.id = l.catalogue_id), 'rows', v_out);
end $$;

-- Puts back what isn't there any more. A thing that became one of ours in the meantime comes back as that one.
create function public.put_list_back(p_saved jsonb, p_only bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l public.lists; v_id bigint := (p_saved -> 'list' ->> 'id')::bigint; t text; v_rows jsonb; v_new boolean := false; v_mine bigint[];
begin
  v_l := jsonb_populate_record(null::public.lists, p_saved -> 'list');
  if not exists (select 1 from public.lists where id = v_id) then
    v_new := true;
    insert into public.catalogues select * from jsonb_populate_record(null::public.catalogues, p_saved -> 'catalogue') on conflict do nothing;
    if exists (select 1 from public.lists where slug = v_l.slug) then v_l.slug := public.free_slug(v_l.name, null); end if;
    v_l.cover_id := null; v_l.guide := false;
    if not exists (select 1 from public.lists where id = v_l.copied_from) then v_l.copied_from := null; end if;
    insert into public.lists overriding system value select v_l.*;
    delete from public.list_addresses a where a.list_id = v_id and p_saved -> 'rows' -> 'list_addresses' @> jsonb_build_array(jsonb_build_object('address', a.address));
  end if;
  foreach t in array case when v_new then public.list_tables() else '{list_members,list_photos,list_added}'::text[] end loop
    v_rows := p_saved -> 'rows' -> t;
    continue when v_rows is null;
    if v_rows -> 0 ? 'entity_id' then
      select jsonb_agg(case when e.id is null then x.r else x.r || jsonb_build_object('entity_id', e.id) end order by x.o) into v_rows
        from jsonb_array_elements(v_rows) with ordinality x(r, o) left join public.entities e on e.id = public.resolve_entity((x.r ->> 'entity_id')::bigint)
        where (e.id is not null or x.r ->> 'entity_id' is null) and (v_new or (x.r ->> 'entity_id')::bigint = any (p_only));
    end if;
    -- A place among the pins that something else has by now.
    if t = 'user_list_settings' then
      select jsonb_agg(case when exists (select 1 from public.user_list_settings s where s.user_id = (r ->> 'user_id')::uuid and s.pin_position = (r ->> 'pin_position')::int)
        then r || '{"pin_position": null}' else r end) into v_rows from jsonb_array_elements(v_rows) r;
    end if;
    execute format('insert into public.%1$I overriding system value select * from jsonb_populate_recordset(null::public.%1$I, $1) on conflict do nothing', t) using coalesce(v_rows, '[]');
  end loop;
  if v_new then
    -- Its old address, unless another list took that.
    update public.lists l set address = coalesce(b.address, l.address), address_own = v_l.address_own and b.address is not null, cover_id = (select p.id from public.list_photos p where p.id = (p_saved -> 'list' ->> 'cover_id')::bigint)
      from (select 1) one left join public.list_addresses b on b.list_id = v_id and b.address = p_saved -> 'list' ->> 'address' where l.id = v_id;
    if (p_saved -> 'list' ->> 'guide')::boolean then
      perform set_config('pinpoint.visual', 'on', true);
      update public.lists set guide = true where id = v_id;
      perform set_config('pinpoint.visual', '', true);
    end if;
    update public.lists set review_state = v_l.review_state, org_approved_at = v_l.org_approved_at where id = v_id;
  end if;
  perform public.refresh_list(v_id);
  select array_agg(m.entity_id) into v_mine from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = v_id and e.created_by = v_l.owner_id and e.status in ('draft', 'unchecked');
  perform public.settle_added(v_mine);
end $$;
-- One list in the place of another in how somebody arranged their profile. Once, when both were there.
create function public.swap_in_layout(p_user uuid, p_from bigint, p_to bigint) returns void
language sql security definer set search_path = '' as $$
  update public.profile_layouts x set
    lists = (select array_agg(v order by o) from (select case when v = p_from then p_to else v end as v, min(o) as o from unnest(x.lists) with ordinality u(v, o) group by 1) q),
    pins = (select array_agg(v order by o) from (select regexp_replace(v, '^' || p_from || '$', p_to::text) as v, min(o) as o from unnest(x.pins) with ordinality u(v, o) group by 1) q)
  where x.user_id = p_user and (p_from = any (x.lists) or p_from::text = any (x.pins));
$$;

-- ── What there is to merge ───────────────────────────────────────────────────────────────────
-- Everything the screen needs about the old list, in one answer.
create function public.my_merge_look(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as materialized (
    select lm.entity_id as id, e.canonical_name as name, t.key as type, lm.rank, lm.ordinal, lm.note, e.created_by = l.owner_id and e.status in ('draft', 'unchecked') and public.is_my_thing(e.id) as mine
    from public.lists l join public.list_members lm on lm.list_id = l.id and not lm.excluded join public.entities e on e.id = lm.entity_id join public.entity_types t on t.id = e.entity_type_id
    where l.id = p_list and l.owner_id = auth.uid()
  ), g as (
    select distinct on (o.entity_id) o.entity_id, o.occurred_on, o.occurred_precision, o.rating, o.status = 'logged' as done from public.logs o
    where o.user_id = auth.uid() and o.entity_id in (select id from m) order by o.entity_id, o.status = 'logged' desc, o.occurred_on desc nulls last, o.id desc
  )
  select jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug, 'icon', l.icon, 'hue', l.hue, 'type', public.list_category(l.id),
    'numbered', l.numbers and exists (select 1 from m where rank is not null),
    'open', l.visibility <> 'private', 'friends', l.for_friends,
    'others', (select count(*) from (select f.user_id from public.list_follows f where f.list_id = l.id union select p.user_id from public.list_people p where p.list_id = l.id) o where o.user_id <> l.owner_id),
    'notes', (select count(*) from m where note is not null), 'photos', (select count(*) from public.list_photos p where p.list_id = l.id),
    'things', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id::text, 'name', m.name, 'type', m.type, 'mine', nullif(m.mine, false), 'done', nullif(g.done, false),
        'on', g.occurred_on, 'precision', case when g.occurred_on is not null then g.occurred_precision end, 'rating', g.rating)) order by m.rank nulls last, m.ordinal nulls first, m.name, m.id), '[]')
      from m left join g on g.entity_id = m.id))
  from public.lists l where l.id = p_list and l.owner_id = auth.uid();
$$;
-- my_match(): when only something they typed themselves has that name, what comes close of ours is looked for as well. "Les Mis"
-- on a list of their own hid "Les Misérables" when a file was brought in. my_match_ours() leaves theirs out altogether.
do $$
declare d text := pg_get_functiondef('public.my_match(text[])'::regprocedure);
begin
  if strpos(d, 'case when x.found is null then y.found') = 0 or strpos(d, 'where x.found is null and length(n.s) >= 3') = 0 or strpos(d, 'e.created_by = v_me and') = 0 then raise exception 'my_match() has changed, look at this step again'; end if;
  d := replace(d, 'case when x.found is null then y.found', 'case when (x.found @> ''[{"mine": false}]'') is not true then y.found');
  d := replace(d, 'where x.found is null and length(n.s) >= 3', 'where (x.found @> ''[{"mine": false}]'') is not true and (x.found is null or e.status = ''active'') and length(n.s) >= 3');
  execute d;
  execute replace(replace(d, 'FUNCTION public.my_match(', 'FUNCTION public.my_match_ours('), 'e.created_by = v_me and', 'false and');
end $$;
-- Which of these things stand on each of these lists of ours.
create function public.my_on_lists(p_lists bigint[], p_ids bigint[]) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.list_id::text, x.ids), '{}') from (
    select m.list_id, jsonb_agg(m.entity_id::text) as ids from public.list_members m
    where m.entity_id = any (p_ids[1:5000]) and m.list_id = any (p_lists[1:20]) and not m.excluded group by 1) x
$$;
-- "Merge with Musicals": the list of ours that at least eight in ten things of an own list fit. Null: nothing to offer. The app
-- leaves out favourites and mixed lists by their name.
create function public.my_merge_offer(p_list bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.lists; v_n int; v_type int; v_fit int; o record;
begin
  select * into l from public.lists x where x.id = p_list and x.owner_id = me and x.taken_down_at is null and not x.guide and x.together_at is null;
  if l.id is null or exists (select 1 from public.user_list_settings s where s.user_id = me and s.list_id = l.id and s.merge_asked) then return null; end if;
  select members into v_n from public.list_sizes where list_id = l.id;
  if coalesce(v_n, 0) not between 3 and 2000 or l.numbers and exists (select 1 from public.list_members m where m.list_id = l.id and m.rank is not null and not m.excluded) then return null; end if;
  select e.entity_type_id, count(*) into v_type, v_fit from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = l.id and not m.excluded group by 1 order by 2 desc limit 1;
  if v_fit * 10 < v_n * 8 then return null; end if;
  select x.id, x.name, t.key, public.takes_new(x.id) as takes into o from public.lists x join public.catalogues c on c.id = x.catalogue_id join public.entity_types t on t.id = c.entity_type_id
    where c.entity_type_id = v_type and x.owner_id is null and x.left_at is null and x.is_official and x.visibility = 'public' and x.derived_from_entity_id is null and x.city_id is null
    order by x.yours_first desc, public.takes_new(x.id) desc, x.id limit 1;
  if o.id is null then return null; end if;
  -- What is on it, and what they typed themselves when it takes that.
  select count(*) into v_fit from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = l.id and not m.excluded and e.entity_type_id = v_type
    and (o.takes and e.status in ('draft', 'unchecked') and e.created_by = me or exists (select 1 from public.list_members i where i.list_id = o.id and i.entity_id = m.entity_id and not i.excluded));
  if v_fit * 10 < v_n * 8 then return null; end if;
  return jsonb_build_object('id', o.id::text, 'name', o.name, 'type', o.key, 'n', v_fit, 'of', v_n);
end $$;
create function public.my_merge_asked(p_list bigint) returns void
language sql security definer set search_path = '' as $$
  insert into public.user_list_settings (user_id, list_id, merge_asked) select auth.uid(), l.id, true from public.lists l where l.id = p_list and l.owner_id = auth.uid()
    on conflict (user_id, list_id) do update set merge_asked = true;
$$;

-- ── Merging ──────────────────────────────────────────────────────────────────────────────────
-- p_into: [{list, items: [{mine, id?}]}], the main list first. mine: the thing on the old list; id: the one of ours that it is.
-- What isn't among them, or turns out not to fit, stays where it is. With others on it the old list always stays.
create function public.my_merge_list(p_key uuid, p_list bigint, p_into jsonb, p_keep boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.lists; t public.lists; g jsonb; r record; v_main bigint := (p_into -> 0 ->> 'list')::bigint; v_all bigint[] := '{}'; v_saved jsonb; v_keep boolean := p_keep;
  v_became jsonb := '[]'; v_typed jsonb := '[]'; v_notes jsonb := '[]'; v_photos jsonb := '[]'; v_before jsonb; v_imports uuid[] := '{}'; v_moved bigint[] := '{}'; v_asked bigint[] := '{}'; v_there bigint[];
  v_key uuid; v_type int; v_group int; v_prim text; v_items jsonb; v_part jsonb; v_lists bigint[] := '{}'; x bigint; v_log bigint; v_note text; v_own boolean; v_left int; v_gone boolean := false; v_pin int; v_mine bigint[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  -- The same tap twice.
  select m.into_list, m.gone, m.photos into r from public.list_merges m where m.id = p_key and m.user_id = me;
  if found then return (select jsonb_build_object('slug', o.slug, 'name', o.name, 'gone', r.gone, 'photos', r.photos) from public.lists o where o.id = r.into_list); end if;
  l := public.own_list(p_list);
  if l.taken_down_at is not null then raise exception 'This list was reported, so it can''t be merged'; end if;
  if jsonb_typeof(p_into) <> 'array' or jsonb_array_length(p_into) not between 1 and 20 then raise exception 'Pick a list first'; end if;
  if (select count(*) from public.list_members where list_id = l.id and not excluded) > 5000 then raise exception 'This list is too long to merge'; end if;
  if exists (select 1 from public.list_follows f where f.list_id = l.id and f.user_id <> me) or exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id <> me) then v_keep := true; end if;
  v_saved := public.save_list(l);
  select coalesce(jsonb_build_object('lists', y.lists, 'pins', y.pins), '{}') into v_before from (select 1) one left join public.profile_layouts y on y.user_id = me;

  for g in select value from jsonb_array_elements(p_into) loop
    select * into t from public.lists o where o.id = (g ->> 'list')::bigint and o.id <> l.id and (o.owner_id = me or o.owner_id is null and o.left_at is null and o.is_official and o.visibility = 'public');
    if t.id is null then raise exception 'That list is not there any more'; end if;
    v_all := v_all || t.id;
    if (select count(*) from jsonb_array_elements(g -> 'items')) = 0 then raise exception 'Nothing to merge'; end if;

    if t.owner_id = me then
      if jsonb_array_length(p_into) > 1 then raise exception 'Pick one list'; end if;
      -- Another list they made: everything goes along, with notes and photos, below what is there.
      v_there := array(select entity_id from public.list_members where list_id = t.id and not excluded);
      v_before := v_before || jsonb_build_object('there', to_jsonb(v_there), 'notes', (select coalesce(jsonb_object_agg(entity_id, note), '{}') from public.list_members where list_id = t.id and note is not null));
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.entity_id, 'note', m.note)) order by m.rank nulls last, m.ordinal nulls first, m.entity_id), '[]') into v_items
        from public.list_members m where m.list_id = l.id and not m.excluded and m.entity_id in (select (i ->> 'mine')::bigint from jsonb_array_elements(g -> 'items') i);
      for x in select generate_series(0, jsonb_array_length(v_items) - 1, 500) loop
        select jsonb_agg(i order by o) into v_part from jsonb_array_elements(v_items) with ordinality q(i, o) where o > x and o <= x + 500;
        perform public.put_on_own_list(t, v_part);
      end loop;
      -- On both: the note that is there stays, and the other goes below it when it fits.
      update public.list_members m set note = case when m.note is null then o.note when m.note = o.note or length(m.note) + length(o.note) > 198 then m.note else m.note || '. ' || o.note end
        from public.list_members o where m.list_id = t.id and o.list_id = l.id and o.entity_id = m.entity_id and o.note is not null and m.entity_id = any (v_there);
      select v_photos || coalesce(jsonb_agg(jsonb_build_object('path', p.storage_path, 'width', p.width, 'height', p.height, 'list', t.id::text, 'thing', p.entity_id::text) order by p.entity_id, p.position, p.id), '[]') into v_photos
        from public.list_photos p where p.list_id = l.id and p.entity_id in (select (i ->> 'id')::bigint from jsonb_array_elements(v_items) i);
      v_mine := array(select e.id from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = l.id and e.created_by = me and e.status in ('draft', 'unchecked'));
      perform public.settle_added(v_mine); perform public.refresh_list(t.id); perform public.send_back(array[t.id]);
      v_asked := array(select (i ->> 'id')::bigint from jsonb_array_elements(v_items) i);
    else
      select y.id, coalesce(y.shown_under_id, y.id), y.primitive into v_type, v_group, v_prim from public.catalogues c join public.entity_types y on y.id = c.entity_type_id where c.id = t.catalogue_id;
      v_items := '[]';
      for r in select (i ->> 'mine')::bigint as mine, public.resolve_entity((i ->> 'id')::bigint) as ours from jsonb_array_elements(g -> 'items') i loop
        continue when not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = r.mine and not m.excluded);
        v_own := public.is_my_thing(r.mine);
        if r.ours is not null and r.ours <> r.mine then
          -- What they typed is one of ours: it becomes that, with its logs. All of it is written down for Undo.
          continue when not v_own or not exists (select 1 from public.entities e where e.id = r.ours and e.status in ('active', 'unchecked'));
          v_became := v_became || jsonb_build_object('mine', r.mine, 'ours', r.ours, 'status', (select status from public.entities where id = r.mine),
            'logs', (select coalesce(jsonb_agg(to_jsonb(o)), '[]') from public.logs o where o.user_id = me and o.entity_id = r.mine),
            'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.list_members m where m.entity_id = r.mine and m.list_id <> l.id),
            'photos', (select coalesce(jsonb_agg(p.id), '[]') from public.list_photos p where p.entity_id = r.mine and p.list_id <> l.id),
            'added', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.list_added m where m.entity_id = r.mine and m.list_id <> l.id),
            'on', (select coalesce(jsonb_agg(m.list_id), '[]') from public.list_members m where m.entity_id = r.ours));
          -- For later on both is for later once, and what is done needs no heart.
          delete from public.logs o where o.user_id = me and o.entity_id = r.mine and o.status = 'wishlisted' and exists (select 1 from public.logs q where q.user_id = me and q.entity_id = r.ours);
          v_lists := v_lists || public.own_becomes(r.mine, r.ours);
          v_items := v_items || jsonb_build_object('id', r.ours);
        else
          -- Typed on a list of anything: from now on it is what the list is of. A play stays a play.
          if v_own and public.takes_new(t.id) and not exists (select 1 from public.entities e join public.entity_types k on k.id = e.entity_type_id where e.id = r.mine and k.primitive::text = v_prim and coalesce(k.shown_under_id, k.id) = v_group) then
            v_typed := v_typed || jsonb_build_object('id', r.mine, 'type', (select entity_type_id from public.entities where id = r.mine));
            update public.entities set entity_type_id = v_type where id = r.mine;
          end if;
          v_items := v_items || jsonb_build_object('id', r.mine);
        end if;
        v_asked := v_asked || coalesce(r.ours, r.mine);
      end loop;
      -- Only what is on it, or what it takes: a wonder that is no World Heritage stays where it is.
      select coalesce(jsonb_agg(i), '[]') into v_items from jsonb_array_elements(v_items) i where exists (select 1 from public.list_members m where m.list_id = t.id and m.entity_id = (i ->> 'id')::bigint and not m.excluded)
        or public.takes_new(t.id) and exists (select 1 from public.entities e where e.id = (i ->> 'id')::bigint and e.created_by = me and e.status in ('draft', 'unchecked'));
      continue when v_items = '[]';
      v_key := md5(p_key::text || t.id)::uuid; v_imports := v_imports || v_key;
      for x in select generate_series(0, jsonb_array_length(v_items) - 1, 500) loop
        select jsonb_agg(i order by o) into v_part from jsonb_array_elements(v_items) with ordinality q(i, o) where o > x and o <= x + 500;
        perform public.my_import(v_key, t.id, v_part);
      end loop;
    end if;
  end loop;
  for x in select distinct u from unnest(v_lists) u where u is not null loop perform public.refresh_list(x); end loop;

  v_moved := array(select m.entity_id from public.list_members m where m.list_id = l.id and not m.excluded and m.entity_id = any (v_asked)
    and exists (select 1 from public.list_members o where o.list_id = any (v_all) and o.entity_id = m.entity_id and not o.excluded));
  if v_moved = '{}' then raise exception 'Nothing on this list fits there'; end if;

  if not v_keep then
    if (select owner_id from public.lists where id = v_main) is null then
      -- A list of ours has no notes of theirs, so those and the photos go to their own logs.
      for r in select m.entity_id, m.note from public.list_members m where m.list_id = l.id and m.entity_id = any (v_moved) and (m.note is not null or exists (select 1 from public.list_photos p where p.list_id = l.id and p.entity_id = m.entity_id)) loop
        select o.id, o.note into v_log, v_note from public.logs o where o.user_id = me and o.entity_id = r.entity_id order by o.status = 'logged' desc, o.occurred_on desc nulls last, o.id desc limit 1;
        if v_log is null then
          update public.way_ticks w set note = coalesce(w.note, r.note) where w.user_id = me and w.entity_id = r.entity_id;
          continue;
        end if;
        if r.note is not null and strpos(coalesce(v_note, ''), r.note) = 0 then
          v_notes := v_notes || jsonb_build_object('log', v_log, 'was', v_note, 'is', concat_ws(E'\n', nullif(v_note, ''), r.note));
          update public.logs set note = concat_ws(E'\n', nullif(v_note, ''), r.note) where id = v_log;
        end if;
        select v_photos || coalesce(jsonb_agg(jsonb_build_object('path', p.storage_path, 'width', p.width, 'height', p.height, 'log', v_log::text) order by p.position, p.id), '[]') into v_photos
          from public.list_photos p where p.list_id = l.id and p.entity_id = r.entity_id;
      end loop;
    end if;
    select count(*) into v_left from public.list_members where list_id = l.id and not excluded and entity_id <> all (v_moved);
    v_gone := v_left = 0;
    if v_gone then
      -- The other list takes its place: on Home when it is new there, and among the pins.
      if exists (select 1 from public.imports i where i.id = any (v_imports) and v_main = any (i.followed)) then
        update public.list_follows n set position = o.position, on_home = o.on_home from public.list_follows o where n.user_id = me and n.list_id = v_main and o.user_id = me and o.list_id = l.id;
      end if;
      select pin_position into v_pin from public.user_list_settings where user_id = me and list_id = l.id;
      perform public.swap_in_layout(me, l.id, v_main);
      -- Something that went into this one before leads to the new one now.
      update public.list_merges set into_list = v_main, lists = array_replace(lists, l.id, v_main) where into_list = l.id;
      delete from public.lists where id = l.id;
      delete from public.catalogues c where c.id = l.catalogue_id and not exists (select 1 from public.lists where catalogue_id = c.id);
      if v_pin is not null and not exists (select 1 from public.user_list_settings where user_id = me and list_id = v_main and pin_position is not null) then
        insert into public.user_list_settings as s (user_id, list_id, pin_position) values (me, v_main, v_pin) on conflict (user_id, list_id) do update set pin_position = excluded.pin_position, updated_at = now();
        v_before := v_before || jsonb_build_object('pin', v_pin);
      end if;
    else
      delete from public.list_added where list_id = l.id and entity_id = any (v_moved);
      delete from public.list_members where list_id = l.id and entity_id = any (v_moved);
      perform public.refresh_list(l.id);
    end if;
    -- What they made is seen by whoever sees the list it stands on now.
    perform public.settle_added(v_moved);
  end if;
  if not v_gone then perform public.my_merge_asked(l.id); end if;

  insert into public.list_merges (id, user_id, list_id, into_list, lists, name, slug, addresses, open, gone, moved, imports, saved, before, photos)
    values (p_key, me, l.id, v_main, v_all, l.name, l.slug, array(select q ->> 'address' from jsonb_array_elements(coalesce(v_saved -> 'rows' -> 'list_addresses', '[]')) q), l.visibility <> 'private', v_gone,
      case when v_keep then '{}' else array(select distinct i from unnest(v_moved || array(select (b ->> 'mine')::bigint from jsonb_array_elements(v_became) b)) i) end,
      v_imports, v_saved, v_before || jsonb_build_object('became', v_became, 'typed', v_typed, 'logs', v_notes, 'kept', v_keep), v_photos);
  return (select jsonb_build_object('slug', o.slug, 'name', o.name, 'gone', v_gone, 'photos', v_photos) from public.lists o where o.id = v_main);
end $$;

-- A photo has its copy now: with the log, or on the other list. Gives false when it has one already or Undo was quicker.
create function public.my_merge_photo(p_key uuid, p_path text, p_to text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.list_merges; p jsonb;
begin
  select * into m from public.list_merges where id = p_key and user_id = me for update;
  select x into p from jsonb_array_elements(m.photos) x where x ->> 'path' = p_path and x ->> 'to' is null;
  if p is null then return false; end if;
  if p ->> 'log' is not null then
    if p_to !~ ('^' || me || '/[0-9]+/[0-9a-f-]{36}\.(webp|jpg|png)$') or not exists (select 1 from public.logs where id = (p ->> 'log')::bigint and user_id = me) then return false; end if;
    insert into public.log_photos (log_id, storage_path, width, height, position) select (p ->> 'log')::bigint, p_to, (p ->> 'width')::int, (p ->> 'height')::int, coalesce(max(position) + 1, 0) from public.log_photos where log_id = (p ->> 'log')::bigint;
  else
    -- Three at most; the ones that are there go first.
    if (select count(*) from public.list_photos where list_id = (p ->> 'list')::bigint and entity_id = (p ->> 'thing')::bigint) >= 3 then return false; end if;
    perform public.my_list_photo((p ->> 'list')::bigint, (p ->> 'thing')::bigint, p_to, (p ->> 'width')::int, (p ->> 'height')::int);
  end if;
  update public.list_merges set photos = (select jsonb_agg(case when x ->> 'path' = p_path then x || jsonb_build_object('to', p_to) else x end order by o) from jsonb_array_elements(photos) with ordinality q(x, o)) where id = p_key;
  return true;
end $$;

-- p_all: right after it, everything is as it was. Without it, up to thirty days later, only the old list comes back and what
-- went into the other one stays there. Gives the address of the list, and the copies of photos that can go.
create function public.my_undo_merge(p_key uuid, p_all boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.list_merges; b jsonb; x bigint; v_key uuid; v_files jsonb := '[]'; v_lists bigint[] := '{}'; v_mine bigint; v_ours bigint; v_there bigint[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  delete from public.list_merges where id = p_key and user_id = me returning * into m;
  if m.id is null or m.saved is null or m.merged_at < now() - interval '30 days' or p_all and m.merged_at < now() - interval '1 day' then raise exception 'This can''t be undone any more'; end if;
  if p_all then
    -- The copies of photos, and the notes that nobody touched since.
    with gone as (delete from public.log_photos p using jsonb_array_elements(m.photos) q where q ->> 'log' is not null and p.storage_path = q ->> 'to' returning p.storage_path),
      off as (delete from public.list_photos p using jsonb_array_elements(m.photos) q where q ->> 'list' is not null and p.storage_path = q ->> 'to' returning p.storage_path)
      select coalesce(jsonb_agg(z), '[]') into v_files from (select jsonb_build_object('bucket', 'log-photos', 'path', storage_path) as z from gone union all select jsonb_build_object('bucket', 'list-photos', 'path', storage_path) from off) f;
    update public.logs g set note = q ->> 'was' from jsonb_array_elements(m.before -> 'logs') q where g.id = (q ->> 'log')::bigint and g.user_id = me and g.note = q ->> 'is';
    if m.before ->> 'pin' is not null then update public.user_list_settings set pin_position = null where user_id = me and list_id = m.into_list and pin_position = (m.before ->> 'pin')::int; end if;
    foreach v_key in array m.imports loop
      if exists (select 1 from public.imports where id = v_key and user_id = me) then perform public.my_undo_import(v_key); end if;
    end loop;
    -- What became ours is what they typed again, also on their other lists.
    for b in select value from jsonb_array_elements(m.before -> 'became') loop
      v_mine := (b ->> 'mine')::bigint; v_ours := (b ->> 'ours')::bigint;
      continue when not exists (select 1 from public.entity_merges e where e.merged_id = v_mine and e.reason = 'own' and e.merged_by = me);
      delete from public.entity_merges where merged_id = v_mine;
      update public.entities set status = (b ->> 'status')::public.entity_status where id = v_mine;
      update public.logs g set entity_id = v_mine from jsonb_array_elements(b -> 'logs') q where g.id = (q ->> 'id')::bigint and g.user_id = me and g.entity_id = v_ours;
      insert into public.logs overriding system value select o.* from jsonb_populate_recordset(null::public.logs, b -> 'logs') o where o.status = 'wishlisted' on conflict do nothing;
      insert into public.list_members select o.* from jsonb_populate_recordset(null::public.list_members, b -> 'members') o where exists (select 1 from public.list_members z where z.list_id = o.list_id and z.entity_id = v_ours) on conflict do nothing;
      update public.list_photos p set entity_id = v_mine where b -> 'photos' @> to_jsonb(p.id) and p.entity_id = v_ours and exists (select 1 from public.list_members z where z.list_id = p.list_id and z.entity_id = v_mine);
      insert into public.list_added select o.* from jsonb_populate_recordset(null::public.list_added, b -> 'added') o where exists (select 1 from public.lists z where z.id = o.list_id) on conflict do nothing;
      delete from public.list_added z using jsonb_array_elements(b -> 'members') o where z.entity_id = v_ours and z.list_id = (o ->> 'list_id')::bigint and not b -> 'on' @> (o -> 'list_id');
      delete from public.list_members z using jsonb_array_elements(b -> 'members') o where z.entity_id = v_ours and z.list_id = (o ->> 'list_id')::bigint and not b -> 'on' @> (o -> 'list_id');
      v_lists := v_lists || array(select (o ->> 'list_id')::bigint from jsonb_array_elements(b -> 'members') o);
      -- The list itself, when it was kept.
      if exists (select 1 from public.lists where id = m.list_id) then
        m.moved := m.moved || v_mine;
        delete from public.list_added z where z.list_id = m.list_id and z.entity_id = v_ours and not b -> 'on' @> to_jsonb(m.list_id);
        delete from public.list_members z where z.list_id = m.list_id and z.entity_id = v_ours and not b -> 'on' @> to_jsonb(m.list_id);
      end if;
    end loop;
    update public.entities e set entity_type_id = (q ->> 'type')::int from jsonb_array_elements(m.before -> 'typed') q where e.id = (q ->> 'id')::bigint and e.created_by = me and e.status in ('draft', 'unchecked');
    if m.before -> 'there' is not null then
      -- Another list of theirs: what came with it goes off again, and the notes are as they were.
      v_there := array(select jsonb_array_elements_text(m.before -> 'there')::bigint);
      delete from public.list_members z where z.list_id = m.into_list and z.entity_id <> all (v_there) and exists (select 1 from jsonb_array_elements(m.saved -> 'rows' -> 'list_members') o where public.resolve_entity((o ->> 'entity_id')::bigint) = z.entity_id);
      update public.list_members z set note = m.before -> 'notes' ->> z.entity_id::text from jsonb_array_elements(m.saved -> 'rows' -> 'list_members') o
        where z.list_id = m.into_list and z.entity_id = any (v_there) and (o ->> 'entity_id')::bigint = z.entity_id and o ->> 'note' is not null and z.note is distinct from m.before -> 'notes' ->> z.entity_id::text;
      v_lists := v_lists || m.into_list;
    end if;
  end if;
  perform public.put_list_back(m.saved, m.moved);
  if p_all and m.gone then
    update public.profile_layouts set lists = case when jsonb_typeof(m.before -> 'lists') = 'array' then array(select q::bigint from jsonb_array_elements_text(m.before -> 'lists') q) end,
      pins = case when jsonb_typeof(m.before -> 'pins') = 'array' then array(select q from jsonb_array_elements_text(m.before -> 'pins') q) end where user_id = me;
  end if;
  -- Taken back: it isn't offered by itself again.
  perform public.my_merge_asked(m.list_id);
  for x in select distinct u from unnest(v_lists) u where exists (select 1 from public.lists where id = u) loop perform public.refresh_list(x); end loop;
  return (select jsonb_build_object('id', l.id::text, 'slug', l.slug, 'name', l.name, 'files', v_files) from public.lists l where l.id = m.list_id);
end $$;

-- What went into this list and can still come back.
create function public.my_merged_into(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'until', (m.merged_at + interval '30 days')::date) order by m.merged_at desc), '[]')
  from public.list_merges m where m.user_id = auth.uid() and p_list = any (m.lists) and m.saved is not null and m.moved <> '{}' and m.merged_at > now() - interval '30 days';
$$;

-- ── Old links ────────────────────────────────────────────────────────────────────────────────
-- Where a list went that isn't there any more. A list only its maker saw leads on for that maker alone.
create function public.list_went(p_slug text) returns text
language sql stable security definer set search_path = '' as $$
  select l.slug from public.list_merges m join public.lists l on l.id = m.into_list
  where m.slug = p_slug and m.gone and (m.open or m.user_id = auth.uid()) and not exists (select 1 from public.lists x where x.slug = p_slug)
    and (l.visibility = 'public' or l.owner_id = auth.uid() or public.i_joined(l.id)) order by m.merged_at desc limit 1;
$$;
create or replace function public.list_at(p_username text, p_address text) returns text
language sql stable security definer set search_path = '' as $$
  with who as materialized (
    select id, 1 as o from public.profiles where lower(username) = lower(p_username)
    union all select user_id, 2 from public.old_usernames where username = lower(p_username)
  ), here as materialized (
    select l.slug, who.o from who join public.list_addresses a on a.owner_id = who.id and a.address = lower(p_address) join public.lists l on l.id = a.list_id
    where l.visibility = 'public' or l.owner_id = auth.uid() or public.i_joined(l.id)
  )
  (select slug from here order by o limit 1)
  union all
  (select l.slug from who join public.list_merges m on m.user_id = who.id and lower(p_address) = any (m.addresses) and m.gone and (m.open or m.user_id = auth.uid()) join public.lists l on l.id = m.into_list
    where (l.visibility = 'public' or l.owner_id = auth.uid() or public.i_joined(l.id)) and not exists (select 1 from here) order by who.o, m.merged_at desc limit 1)
  limit 1;
$$;

revoke all on function public.list_tables(), public.save_list(public.lists), public.put_list_back(jsonb, bigint[]), public.swap_in_layout(uuid, bigint, bigint), public.my_merge_look(bigint), public.my_match_ours(text[]), public.my_on_lists(bigint[], bigint[]), public.my_merge_offer(bigint),
  public.my_merge_asked(bigint), public.my_merge_list(uuid, bigint, jsonb, boolean), public.my_merge_photo(uuid, text, text), public.my_undo_merge(uuid, boolean), public.my_merged_into(bigint), public.list_went(text) from public, anon, authenticated;
grant execute on function public.my_merge_look(bigint), public.my_match_ours(text[]), public.my_on_lists(bigint[], bigint[]), public.my_merge_offer(bigint), public.my_merge_asked(bigint), public.my_merge_list(uuid, bigint, jsonb, boolean),
  public.my_merge_photo(uuid, text, text), public.my_undo_merge(uuid, boolean), public.my_merged_into(bigint) to authenticated;
grant execute on function public.list_went(text) to anon, authenticated;
