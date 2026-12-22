-- People make lists and change the ones they made (plan of 22 Dec 2026, step 2).
-- Same rule as the back-end: no write grants on catalogue tables. Every edit goes through a my_* function that
-- first checks whose list it is. Edits on a list that was reviewed before go into catalogue_edits, so the
-- back-end can show what changed since; edits on other lists are nobody's business and are not kept.

set lock_timeout = '5s';

-- Things people add -----------------------------------------------------------------------
-- draft: hidden, only its maker sees it. unchecked: seen on public lists, not in search. active: checked.
alter table public.entities add column created_by uuid references auth.users(id) on delete set null;
comment on column public.entities.created_by is 'Who added it on a list of their own; null = Pinpoint or an import.';
create index entities_created_by_idx on public.entities (created_by) where created_by is not null;

drop policy "entities are public" on public.entities;
create policy "entities are public" on public.entities for select to anon, authenticated
  using (status <> 'draft' or created_by = (select auth.uid()));

-- That somebody has a private list, and how far they are on it, is nobody else's business either: rows about a list
-- you can't see don't show. Restrictive, so it holds whatever the other policies say.
create policy "only lists you can see" on public.list_follows as restrictive for select to anon, authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.lists l where l.id = list_id));
create policy "only lists you can see" on public.user_list_progress as restrictive for select to anon, authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.lists l where l.id = list_id));

-- Puts things people added at the right state: unchecked while a list others can see holds it, or while somebody
-- else logged it (their diary must not lose it), else draft. Checked things are left alone.
create or replace function public.settle_added(p_ids bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.entities e set status = s.want
  from (
    select x.id, case when
        exists (select 1 from public.list_members m join public.lists l on l.id = m.list_id
                where m.entity_id = x.id and not m.excluded and l.visibility <> 'private')
        or exists (select 1 from public.logs g where g.entity_id = x.id and g.user_id <> x.created_by)
      then 'unchecked' else 'draft' end::public.entity_status as want
    from public.entities x where x.id = any(p_ids) and x.created_by is not null and x.status in ('draft', 'unchecked')
  ) s where e.id = s.id and e.status <> s.want;
$$;

-- Mine to edit: I added it, it is not checked yet, and nobody else logged it or has it on a list.
create or replace function public.is_my_thing(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.entities e where e.id = p_id and e.created_by = auth.uid() and e.status in ('draft', 'unchecked')
    and not exists (select 1 from public.logs g where g.entity_id = e.id and g.user_id <> e.created_by)
    and not exists (select 1 from public.list_members m join public.lists l on l.id = m.list_id
                    where m.entity_id = e.id and not m.excluded and l.owner_id is distinct from e.created_by));
$$;

-- Counts, for one list -----------------------------------------------------------------------
-- refresh_entities() rebuilds everything inside a thing. For a list of countries that is half the catalogue, so
-- a change to one list refreshes only that list. Same result as refresh_list_member_places().
create or replace function public.refresh_list(p_list bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_member_places where list_id = p_list;
  insert into public.list_member_places (list_id, entity_id, place_id)
  with m as (select list_id, entity_id from public.list_members where not excluded and list_id = p_list)
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0;
  delete from public.list_place_counts where list_id = p_list;
  insert into public.list_place_counts (list_id, place_id, members)
    select list_id, place_id, count(*)::int from public.list_member_places where list_id = p_list group by 1, 2;

  -- Same counting as recompute_user_progress(), for everyone at once. A private list only counts for its maker.
  delete from public.user_list_progress where list_id = p_list;
  insert into public.user_list_progress (user_id, list_id, mode, logged_count, total_count, updated_at)
  select g.user_id, p_list, g.mode, count(distinct lm.entity_id)::int,
    (select count(*)::int from public.list_members t where t.list_id = p_list and not t.excluded), now()
  from public.list_members lm
  join public.lists l on l.id = lm.list_id
  join public.containment_closure cc on cc.ancestor_id = lm.entity_id
  join (select o.user_id, o.mode, coalesce(mg.surviving_id, o.entity_id) as entity_id
        from public.logs o left join public.entity_merges mg on mg.merged_id = o.entity_id and mg.unmerged_at is null
        where o.status = 'logged') g on g.entity_id = cc.descendant_id
  where lm.list_id = p_list and not lm.excluded
    and (l.visibility <> 'private' or l.owner_id is null or l.owner_id = g.user_id)
    and not exists (select 1 from public.list_tick_exceptions x where x.user_id = g.user_id and x.list_id = p_list and x.entity_id = lm.entity_id)
  group by g.user_id, g.mode;
end $$;

-- Helpers ------------------------------------------------------------------------------------
create or replace function public.own_list(p_id bigint) returns public.lists
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into l from public.lists where id = p_id and owner_id = auth.uid() for update;
  if l.id is null then raise exception 'This is not a list of yours'; end if;
  return l;
end $$;

create or replace function public.free_slug(p_name text, p_not bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_base text := coalesce(nullif(left(public.slugify(p_name), 80), ''), 'list'); v_slug text; n int := 1;
begin
  v_slug := v_base;
  while exists (select 1 from public.lists where slug = v_slug and id is distinct from p_not) loop n := n + 1; v_slug := v_base || '-' || n; end loop;
  return v_slug;
end $$;

create or replace function public.list_category(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select t.key from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id where l.id = p_id;
$$;

-- Nobody can add a country or a World Heritage Site: such a new thing is "Something else".
create or replace function public.addable_category(p_key text) returns text
language sql immutable set search_path = '' as $$
  select case when p_key = any(public.fixed_categories()) then 'other' else p_key end;
$$;

-- Puts things on a list of the caller. p_items: [{"id": "12"}] for things that exist, [{"name": "Keutenberg"}] for new ones.
create or replace function public.put_on_own_list(l public.lists, p_items jsonb, out added bigint[], out was_off jsonb, out made bigint[])
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_ids bigint[]; v_type int; v_ranked boolean;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then raise exception 'At most 500 things at a time'; end if;
  if (select count(*) from public.list_members where list_id = l.id and not excluded) + jsonb_array_length(p_items) > 5000 then
    raise exception 'A list holds up to 5,000 things'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where x ->> 'id' is null and length(trim(coalesce(x ->> 'name', ''))) not between 1 and 200) then
    raise exception 'A name has 1 to 200 letters'; end if;
  select array_agg(public.resolve_entity((x ->> 'id')::bigint)) into v_ids from jsonb_array_elements(p_items) x where x ->> 'id' is not null;
  if exists (select 1 from unnest(v_ids) i where not exists (
      select 1 from public.entities e where e.id = i and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')))) then
    raise exception 'One of these things is not there any more'; end if;

  if exists (select 1 from jsonb_array_elements(p_items) x where x ->> 'id' is null) then
    if (select count(*) from public.entities where created_by = v_me and status in ('draft', 'unchecked')) + jsonb_array_length(p_items) > 2000 then
      raise exception 'You have added a lot of new things already. Suggest them to us instead'; end if;
    select id into v_type from public.entity_types where key = public.addable_category(public.list_category(l.id));
    with n as (
      insert into public.entities (entity_type_id, canonical_name, slug, source, status, created_by)
        select v_type, y.name, public.slugify(y.name), 'pinpoint', 'draft', v_me
        from (select trim(x ->> 'name') as name, min(o) as o from jsonb_array_elements(p_items) with ordinality t(x, o) where x ->> 'id' is null group by 1) y
        order by y.o returning id)
    select array_agg(id) into made from n;
    update public.entities set natural_key = id::text where id = any(made);
    insert into public.containment_closure (ancestor_id, descendant_id, kind, depth) select i, i, 'geographic', 0 from unnest(made) i;
  end if;

  -- In the order they were given: a new thing takes the place of its name.
  with given as (
    select case when x ->> 'id' is not null then public.resolve_entity((x ->> 'id')::bigint)
      else (select e.id from public.entities e where e.id = any(made) and e.canonical_name = trim(x ->> 'name')) end as id, o
    from jsonb_array_elements(p_items) with ordinality t(x, o))
  select array_agg(id order by o) into v_ids from (select id, min(o) as o from given group by id) s;
  select coalesce(jsonb_agg(entity_id), '[]') into was_off from public.list_members where list_id = l.id and entity_id = any(v_ids) and excluded;
  v_ranked := exists (select 1 from public.list_members where list_id = l.id and rank is not null and not excluded);
  with a as (
    insert into public.list_members as m (list_id, entity_id, ordinal, rank, pinned)
      select l.id, i, b.o + n, case when v_ranked then b.r + n end, true
      from unnest(v_ids) with ordinality t(i, n),
        (select coalesce(max(ordinal), 0) as o, coalesce(max(rank) filter (where not excluded), 0) as r from public.list_members where list_id = l.id) b
      where not exists (select 1 from public.list_members h where h.list_id = l.id and h.entity_id = i and not h.excluded)
      on conflict (list_id, entity_id) do update set excluded = false, pinned = true, ordinal = excluded.ordinal, rank = excluded.rank
      returning m.entity_id)
  select array_agg(entity_id) into added from a;
end $$;

-- Log details a list adds to what its categories ask already. The first one stands in the form, the rest behind a button.
create or replace function public.list_own_details(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(field_key order by field_key) from public.list_log_fields where list_id = p_id and field_key in ('rating', 'companions', 'note');
$$;
create or replace function public.write_list_details(p_id bigint, p_details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb := case when jsonb_typeof(p_details) = 'array' then p_details else '[]' end;
begin
  if exists (select 1 from jsonb_array_elements_text(v) x where x not in ('rating', 'companions', 'note')) then raise exception 'Unknown log detail'; end if;
  delete from public.list_log_fields where list_id = p_id and field_key in ('rating', 'companions', 'note') and not v ? field_key;
  insert into public.list_log_fields (list_id, field_key, placement, position)
    select p_id, k, case when k = 'rating' then 'first' else 'button' end, 20 + o
    from unnest(array['rating', 'companions', 'note']) with ordinality t(k, o) where v ? k
    on conflict (list_id, field_key) do nothing;
end $$;

-- An edit by the maker. Kept only once the list was reviewed.
create or replace function public.note_own_edit(l public.lists, p_action text, p_entity bigint, p_detail text, p_before jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if l.reviewed_at is not null then perform public.note_edit(p_action, p_entity, l.id, l.name, p_detail, p_before); end if;
end $$;

-- A public list is in Explore at once, with the grey mark. It comes up for a check once this many others follow it, or
-- when its maker asks. The number is kept here and nowhere else.
create or replace function public.followers_for_check() returns int language sql immutable set search_path = '' as 'select 10';

-- Making and changing ----------------------------------------------------------------------------
create or replace function public.my_new_list(p_name text, p_category text, p_items jsonb, p_public boolean, p_details jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); l public.lists; v_type int; v_cat int; v_added bigint[];
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 120 then raise exception 'Give the list a name'; end if;
  select id into v_type from public.entity_types where key = p_category and merged_into_id is null;
  if v_type is null then raise exception 'Pick a category'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own list' || v_me::text, 0));
  if (select count(*) from public.lists where owner_id = v_me) >= 200 then raise exception 'You can make up to 200 lists'; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class)
    values ('made_' || replace(gen_random_uuid()::text, '-', ''), 'Made in the app', v_type, 'finite') returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility, owner_id)
    values (v_cat, trim(p_name), public.free_slug(p_name, null), 'manual', 'private', v_me) returning * into l;
  v_added := (public.put_on_own_list(l, p_items)).added;
  -- Your own list stands on Home.
  insert into public.list_follows (user_id, list_id, position)
    select v_me, l.id, coalesce(max(position), -1) + 1 from public.list_follows where user_id = v_me;
  perform public.refresh_list(l.id);
  perform public.my_save_list(l.id, jsonb_build_object('details', p_details) || case when p_public then '{"visibility": "public"}' else '{}' end::jsonb);
  return jsonb_build_object('id', l.id::text, 'slug', l.slug);
end $$;

-- p_fields: name, description, default_order, category, themes (only for "Something else"), details (extra log details), visibility. Returns the slug.
create or replace function public.my_save_list(p_id bigint, p_fields jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_old jsonb; v_new jsonb; v_type text; v_slug text; v_mine bigint[];
begin
  l := public.own_list(p_id);
  if exists (select 1 from jsonb_object_keys(p_fields) k where k not in ('name', 'description', 'default_order', 'category', 'themes', 'details', 'visibility')) then
    raise exception 'Unknown field';
  end if;
  v_type := public.list_category(p_id);
  v_old := jsonb_build_object('name', l.name, 'description', l.description, 'default_order', l.default_order, 'category', v_type,
    'themes', public.list_own_themes(p_id), 'details', public.list_own_details(p_id), 'visibility', l.visibility);
  if p_fields ? 'description' then p_fields := p_fields || jsonb_build_object('description', nullif(trim(p_fields ->> 'description'), '')); end if;
  if p_fields ? 'name' then p_fields := p_fields || jsonb_build_object('name', trim(p_fields ->> 'name')); end if;
  if p_fields ? 'themes' then p_fields := p_fields || jsonb_build_object('themes', case when jsonb_typeof(p_fields -> 'themes') = 'array' then
    (select jsonb_agg(distinct x order by x) from jsonb_array_elements_text(p_fields -> 'themes') x) end); end if;
  if p_fields ? 'details' then p_fields := p_fields || jsonb_build_object('details', case when jsonb_typeof(p_fields -> 'details') = 'array' then
    (select jsonb_agg(distinct x order by x) from jsonb_array_elements_text(p_fields -> 'details') x) end); end if;
  -- Other categories bring their own themes.
  if coalesce(p_fields ->> 'category', v_type) <> 'other' then p_fields := p_fields || '{"themes": null}'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v_new from jsonb_each(p_fields) where value is distinct from coalesce(v_old -> key, 'null');
  if v_new = '{}' then return l.slug; end if;
  if v_new ? 'name' and length(coalesce(v_new ->> 'name', '')) not between 1 and 120 then raise exception 'Give the list a name'; end if;
  if length(v_new ->> 'description') > 500 then raise exception 'Keep the line about it under 500 letters'; end if;
  if v_new ->> 'default_order' not in ('rank', 'newest', 'oldest', 'az', 'logged', 'stars') then raise exception 'Unknown order'; end if;
  if v_new ? 'visibility' and coalesce(v_new ->> 'visibility', '') not in ('private', 'public') then raise exception 'Pick who sees it'; end if;
  if v_new ->> 'visibility' = 'public' and not exists (select 1 from public.list_members where list_id = p_id and not excluded) then
    raise exception 'Add something first. An empty list stays with you'; end if;

  if v_new ? 'category' then
    if not exists (select 1 from public.entity_types where key = v_new ->> 'category' and merged_into_id is null) then raise exception 'Pick a category'; end if;
    update public.catalogues set entity_type_id = (select id from public.entity_types where key = v_new ->> 'category') where id = l.catalogue_id;
    -- What you added yourself for this list moves along.
    update public.entities e set entity_type_id = (select id from public.entity_types where key = public.addable_category(v_new ->> 'category'))
    from public.list_members m, public.entity_types t
    where m.list_id = p_id and m.entity_id = e.id and t.id = e.entity_type_id and t.key = public.addable_category(v_type)
      and e.created_by = auth.uid() and public.is_my_thing(e.id);
  end if;
  if v_new ? 'themes' then
    if exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(v_new -> 'themes') = 'array' then v_new -> 'themes' else '[]' end) x
               where not exists (select 1 from public.themes where key = x)) then raise exception 'Unknown theme'; end if;
    delete from public.list_themes where list_id = p_id;
    insert into public.list_themes (list_id, theme_id)
      select p_id, id from public.themes where jsonb_typeof(v_new -> 'themes') = 'array' and v_new -> 'themes' ? key;
  end if;
  if v_new ? 'details' then perform public.write_list_details(p_id, v_new -> 'details'); end if;
  -- The address follows the name for as long as nobody else can have it.
  v_slug := case when v_new ? 'name' and l.visibility = 'private' and l.review_state = 'none'
      and not exists (select 1 from public.list_follows where list_id = p_id and user_id <> l.owner_id) then public.free_slug(v_new ->> 'name', p_id) else l.slug end;
  update public.lists set
    name = case when v_new ? 'name' then v_new ->> 'name' else name end, slug = v_slug,
    description = case when v_new ? 'description' then v_new ->> 'description' else description end,
    default_order = case when v_new ? 'default_order' then v_new ->> 'default_order' else default_order end,
    visibility = case when v_new ? 'visibility' then (v_new ->> 'visibility')::public.list_visibility else visibility end
  where id = p_id;
  -- These are in other tables, so the trigger on lists does not see them.
  if v_new ?| array['category', 'themes', 'details'] then perform public.send_back(array[p_id]); end if;
  if v_new ? 'visibility' then
    select array_agg(entity_id) into v_mine from public.list_members where list_id = p_id;
    perform public.settle_added(v_mine);
    perform public.refresh_list(p_id);
    perform public.queue_when_followed(p_id);
  end if;
  if v_new - 'visibility' <> '{}' then
    perform public.note_own_edit(l, 'edit_list', null,
      (select string_agg(replace(key, '_', ' '), ', ' order by key) from jsonb_each(v_new - 'visibility')),
      jsonb_build_object('fields', (select jsonb_object_agg(key, coalesce(v_old -> key, 'null')) from jsonb_each(v_new - 'visibility'))));
  end if;
  return v_slug;
end $$;

create or replace function public.my_list_add(p_list bigint, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare l public.lists; r record; n int;
begin
  l := public.own_list(p_list);
  r := public.put_on_own_list(l, p_items);
  n := coalesce(cardinality(r.added), 0);
  if n = 0 then return 0; end if;
  perform public.settle_added(r.added);
  perform public.refresh_list(p_list);
  perform public.note_own_edit(l, 'list_add', case when n = 1 then r.added[1] end,
    case when n = 1 then (select canonical_name from public.entities where id = r.added[1]) || ' added' else n || ' things added' end,
    jsonb_build_object('added', to_jsonb(r.added), 'excluded', r.was_off, 'new', to_jsonb(coalesce(r.made, '{}'))));
  return n;
end $$;

create or replace function public.my_list_remove(p_list bigint, p_entity bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  l := public.own_list(p_list);
  if l.visibility = 'public' and (select count(*) from public.list_members where list_id = p_list and not excluded) = 1 then
    raise exception 'A public list needs at least one thing. Make it private first'; end if;
  update public.list_members set excluded = true, rank = null where list_id = p_list and entity_id = p_entity and not excluded;
  if not found then return; end if;
  -- Close the gap in a ranking.
  update public.list_members m set rank = o.n
  from (select entity_id, row_number() over (order by rank) as n from public.list_members where list_id = p_list and not excluded and rank is not null) o
  where m.list_id = p_list and m.entity_id = o.entity_id and m.rank <> o.n;
  perform public.settle_added(array[p_entity]);
  perform public.refresh_list(p_list);
  perform public.note_own_edit(l, 'list_remove', p_entity, (select canonical_name from public.entities where id = p_entity) || ' taken off', null);
end $$;

-- Puts one thing at a place and numbers the whole list; null takes the ranking away.
create or replace function public.my_list_move(p_list bigint, p_entity bigint, p_to int) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_before jsonb;
begin
  l := public.own_list(p_list);
  if p_to is not null and not exists (select 1 from public.list_members where list_id = p_list and entity_id = p_entity and not excluded) then
    raise exception 'That thing is not on this list'; end if;
  select jsonb_build_object('locked', l.order_locked, 'ranks', coalesce(jsonb_object_agg(entity_id::text, rank), '{}'))
    into v_before from public.list_members where list_id = p_list and rank is not null;
  if p_to is null then
    update public.list_members set rank = null where list_id = p_list and rank is not null;
  else
    with others as (
      select m.entity_id, row_number() over (order by m.rank nulls last, m.ordinal nulls first, e.canonical_name) as n
      from public.list_members m join public.entities e on e.id = m.entity_id
      where m.list_id = p_list and not m.excluded and m.entity_id <> p_entity
    ), want as (
      select entity_id, case when n >= greatest(p_to, 1) then n + 1 else n end as n from others
      union all select p_entity, least(greatest(p_to, 1), (select count(*) + 1 from others))
    )
    update public.list_members m set rank = w.n from want w
    where m.list_id = p_list and m.entity_id = w.entity_id and m.rank is distinct from w.n;
  end if;
  update public.lists set order_locked = true where id = p_list;
  perform public.note_own_edit(l, 'list_order', null, case when p_to is null then 'ranking removed'
    else (select canonical_name from public.entities where id = p_entity) || ' to place ' || p_to end, v_before);
end $$;

-- Logs belong to things, so they stay. Things you added for this list go when nothing else needs them.
create or replace function public.my_delete_list(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_mine bigint[];
begin
  l := public.own_list(p_id);
  select array_agg(e.id) into v_mine from public.list_members m join public.entities e on e.id = m.entity_id
    where m.list_id = p_id and e.created_by = auth.uid() and e.status in ('draft', 'unchecked');
  delete from public.lists where id = p_id;
  delete from public.catalogues c where c.id = l.catalogue_id and not exists (select 1 from public.lists where catalogue_id = c.id);
  perform public.drop_unused(to_jsonb(v_mine));
  perform public.settle_added(v_mine);
end $$;

-- The name and countries of a thing you added yourself, while nobody else uses it.
create or replace function public.my_save_thing(p_id bigint, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not public.is_my_thing(p_id) then raise exception 'Others use this one too. Suggest an edit instead'; end if;
  if exists (select 1 from jsonb_object_keys(p_fields) k where k not in ('name', 'countries')) then raise exception 'Unknown field'; end if;
  perform public.write_entity_fields(p_id, p_fields);
  -- Its country decides which other lists a log of it moves, and only you can have logged it.
  if p_fields ? 'countries' then perform public.recompute_user_progress(auth.uid()); end if;
end $$;

-- Reading ------------------------------------------------------------------------------------------
create or replace function public.my_own_list(p_id bigint, p_q text default null, p_limit int default 200, p_offset int default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (
    select lm.rank, lm.ordinal, e.id, e.canonical_name, e.name_key, e.created_by, e.status, t.key as type_key
    from public.lists l join public.list_members lm on lm.list_id = l.id and not lm.excluded
    join public.entities e on e.id = lm.entity_id join public.entity_types t on t.id = e.entity_type_id
    where l.id = p_id and l.owner_id = auth.uid()
  ), hit as (
    select * from m where nullif(trim(p_q), '') is null or strpos(name_key, public.f_unaccent(trim(p_q))) > 0
  ), page as (
    select *, row_number() over (order by rank nulls last, ordinal nulls first, canonical_name, id) as o from hit
    order by o limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug, 'description', l.description, 'default_order', l.default_order,
    'category', public.list_category(l.id), 'themes', public.list_own_themes(l.id), 'details', public.list_own_details(l.id),
    'public', l.visibility <> 'private', 'review', l.review_state, 'check_at', public.followers_for_check(),
    'followers', (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id <> l.owner_id),
    'ranked', exists (select 1 from m where rank is not null), 'things', (select count(*) from m), 'found', (select count(*) from hit),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'type', type_key, 'rank', rank,
        'mine', created_by is not null and public.is_my_thing(id), 'countries', case when created_by = auth.uid() then public.entity_country_codes(id) end) order by o), '[]') from page))
  from public.lists l where l.id = p_id and l.owner_id = auth.uid();
$$;

-- For each pasted name: the things with that name or other name, or else up to three that look like it.
-- Finds what is in search, and what you added yourself.
create or replace function public.my_match(p_names text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if cardinality(p_names) > 100 then raise exception 'At most 100 names at a time'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('name', n.name, 'exact', x.found, 'like', case when x.found is null then y.found end) order by n.o), '[]')
    from (select left(trim(u), 200) as name, public.f_unaccent(left(trim(u), 200)) as s, min(o) as o from unnest(p_names) with ordinality t(u, o) where trim(u) <> '' group by 1, 2) n
    left join lateral (
      select jsonb_agg(jsonb_build_object('id', h.id::text, 'name', h.canonical_name, 'type', h.key, 'country', public.entity_country_codes(h.id) ->> 0) order by h.id) as found from (
        select e.id, e.canonical_name, t.key from (
          select i.id from public.entities i where public.f_unaccent(i.canonical_name) = n.s
          union select a.entity_id from public.entity_aliases a where public.f_unaccent(a.alias) = n.s) c
        join public.entities e on e.id = c.id join public.entity_types t on t.id = e.entity_type_id
        where e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
        order by e.id limit 8) h) x on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('id', h.id::text, 'name', h.canonical_name, 'type', h.key, 'country', public.entity_country_codes(h.id) ->> 0) order by h.sim desc, h.id) as found from (
        select e.id, e.canonical_name, t.key, extensions.word_similarity(n.s, public.f_unaccent(e.canonical_name)) as sim
        from public.entities e join public.entity_types t on t.id = e.entity_type_id
        where x.found is null and length(n.s) >= 3 and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked'))
          and n.s operator(extensions.<%) public.f_unaccent(e.canonical_name)
        order by sim desc, length(e.canonical_name), e.id limit 3) h) y on true);
end $$;

-- Lists by name: Pinpoint's, those people made public, and your own.
create or replace function public.search_lists(p_q text, p_limit int default 6) returns setof bigint
language sql stable set search_path to '' as $$
  select l.id from public.lists l
  where (l.is_official or l.owner_id is not null and l.visibility = 'public' or l.owner_id = (select auth.uid()))
    and l.derived_from_entity_id is null and length(trim(p_q)) >= 2
    and public.f_unaccent(l.name) like '%' || public.f_unaccent(trim(p_q)) || '%'
  order by l.owner_id = (select auth.uid()) desc nulls last, public.f_unaccent(l.name) like public.f_unaccent(trim(p_q)) || '%' desc, l.is_official desc, length(l.name)
  limit least(greatest(p_limit, 1), 20)
$$;

-- The check by Pinpoint --------------------------------------------------------------------------------
create or replace function public.queue_when_followed(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  update public.lists l set review_state = 'waiting'
  where l.id = p_id and l.owner_id is not null and l.visibility = 'public' and l.review_state = 'none'
    and (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id <> l.owner_id) >= public.followers_for_check();
$$;
create or replace function public.list_followed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.queue_when_followed(new.list_id);
  return null;
end $$;
drop trigger if exists list_followed on public.list_follows;
create trigger list_followed after insert on public.list_follows for each row execute function public.list_followed();

create or replace function public.my_ask_check(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lists;
begin
  l := public.own_list(p_id);
  if l.visibility <> 'public' then raise exception 'Only a list everyone can see is checked'; end if;
  if l.review_state = 'declined' then raise exception 'Change the list first, then ask again'; end if;
  update public.lists set review_state = 'waiting' where id = p_id and review_state = 'none';
end $$;

-- A change by the maker sends an approved list back. After a change a declined list can be asked for again.
create or replace function public.send_back(p_lists bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.lists set org_approved_at = null,
    review_state = case when auth.uid() is null or public.is_admin() then review_state when review_state = 'approved' then 'waiting' when review_state = 'declined' then 'none' else review_state end
  where id = any(p_lists) and (org_approved_at is not null or review_state in ('approved', 'declined'));
$$;
create or replace function public.list_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.org_approved_at := case when new.org_approved_at is distinct from old.org_approved_at then new.org_approved_at end;
  if new.review_state in ('approved', 'declined') and auth.uid() is not null and not public.is_admin() then
    new.review_state := case new.review_state when 'approved' then 'waiting' else 'none' end; end if;
  return new;
end $$;
create or replace function public.list_members_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.send_back((select array_agg(distinct list_id) from changed));
  return null;
end $$;

-- Approving a list also checks what its maker added to it: from then on search finds those things.
create or replace function public.admin_review_list(p_id bigint, p_approve boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_ids bigint[];
begin
  perform public.require_admin();
  select * into l from public.lists where id = p_id for update;
  if l.id is null then raise exception 'That list does not exist'; end if;
  if l.owner_id is null and l.maker_org_id is null then raise exception 'Pinpoint''s own lists need no approval'; end if;
  if l.owner_id is not null and l.visibility = 'private' then raise exception 'Its maker took this list back'; end if;
  update public.lists set review_state = case when p_approve then 'approved' else 'declined' end, reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_id;
  if p_approve then
    with u as (update public.entities e set status = 'active' from public.list_members m
      where m.list_id = p_id and not m.excluded and m.entity_id = e.id and e.status = 'unchecked' returning e.id)
    select array_agg(id) into v_ids from u;
  end if;
  return public.note_edit(case when p_approve then 'approve' else 'decline' end, null, p_id, l.name, null,
    jsonb_build_object('review_state', l.review_state, 'reviewed_at', l.reviewed_at, 'reviewed_by', l.reviewed_by, 'checked', to_jsonb(coalesce(v_ids, '{}'))));
end $$;

-- What the maker changed since the last check, with what cancels out left away, and which things are new on here.
create or replace function public.admin_list_changes(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (
    with l as (select * from public.lists where id = p_id and visibility <> 'private'),
    ed as (select h.* from public.catalogue_edits h join l on h.list_id = l.id and h.actor = l.owner_id
           where h.created_at > l.reviewed_at and h.undone_at is null),
    moves as (
      select distinct on (x.entity) x.entity, x.action from (
        select ed.id, ed.action, a::bigint as entity from ed cross join lateral jsonb_array_elements_text(ed.before -> 'added') a where ed.action = 'list_add'
        union all select id, action, entity_id from ed where action = 'list_remove') x order by x.entity, x.id),
    net as (
      select e.canonical_name as name, v.action, exists (select 1 from public.list_members m where m.list_id = p_id and m.entity_id = v.entity and not m.excluded) as here
      from moves v join public.entities e on e.id = v.entity),
    now_ as (select to_jsonb(l) || jsonb_build_object('category', public.list_category(l.id), 'themes', public.list_own_themes(l.id), 'details', public.list_own_details(l.id)) as v from l),
    fields as (
      select distinct on (f.key) f.key, f.value as was, coalesce(now_.v -> f.key, 'null') as is_now
      from ed cross join now_ cross join lateral jsonb_each(ed.before -> 'fields') f where ed.action = 'edit_list' order by f.key, ed.id)
    select jsonb_build_object(
      'added', (select coalesce(jsonb_agg(name order by name), '[]') from net where action = 'list_add' and here),
      'removed', (select coalesce(jsonb_agg(name order by name), '[]') from net where action = 'list_remove' and not here),
      'fields', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'was', was, 'now', is_now) order by key), '[]') from fields where was <> is_now),
      'reordered', exists (select 1 from ed where action = 'list_order'),
      'new', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id::text, 'name', e.canonical_name) order by e.canonical_name), '[]')
        from l join public.list_members m on m.list_id = l.id and not m.excluded join public.entities e on e.id = m.entity_id and e.status = 'unchecked')));
end $$;

-- Small changes to bigger functions. The rest of each stays whatever the latest version is.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
declare
  -- "Only me" holds for the back-end too: private lists of people, and what they added there, do not show.
  v_list text := '(%1$s.owner_id is null or %1$s.visibility <> ''private'' or %1$s.owner_id = auth.uid())';
  v_thing text := '(%1$s.status <> ''draft'' or %1$s.created_by is null or %1$s.created_by = auth.uid())';
begin
  perform pg_temp.patch('public.recompute_user_progress(uuid)', 'where lm.excluded = false',
    'where lm.excluded = false and exists (select 1 from public.lists vl where vl.id = lm.list_id and (vl.visibility <> ''private'' or vl.owner_id is null or vl.owner_id = p_user_id))');
  perform pg_temp.patch('public.suggest(text,bigint,bigint,text,text,text)', 'status = ''active''', 'status in (''active'', ''unchecked'')');
  perform pg_temp.patch('public.admin_undo(bigint)', 'elsif h.action in (''approve'', ''decline'') then',
    'elsif h.action in (''approve'', ''decline'') then
    update public.entities set status = ''unchecked'' where status = ''active'' and b -> ''checked'' @> to_jsonb(id);');
  perform pg_temp.patch('public.admin_queue()', 'where l.review_state = ''waiting''', 'where l.review_state = ''waiting'' and l.visibility = ''public''');
  -- Most followed first: that is where a check matters most.
  perform pg_temp.patch('public.admin_queue()', '''again'', l.reviewed_at is not null,',
    '''again'', l.reviewed_at is not null, ''followers'', (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id is distinct from l.owner_id),');
  perform pg_temp.patch('public.admin_queue()', 'order by l.id)', 'order by (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id is distinct from l.owner_id) desc, l.id)');
  perform pg_temp.patch('public.admin_undo(bigint)', 'v_edit := public.admin_save_list(h.list_id, b -> ''fields'');',
    'if b -> ''fields'' ? ''details'' then perform public.write_list_details(h.list_id, b -> ''fields'' -> ''details''); end if;
    if (b -> ''fields'') - ''details'' <> ''{}'' then v_edit := public.admin_save_list(h.list_id, (b -> ''fields'') - ''details''); end if;');
  perform pg_temp.patch('public.admin_queue()', 'join public.lists ml on ml.id = mm.list_id', 'join public.lists ml on ml.id = mm.list_id and ' || format(v_list, 'ml'));
  perform pg_temp.patch('public.admin_lists(text,text,int,int)', 'where l.derived_from_entity_id is null', 'where l.derived_from_entity_id is null and ' || format(v_list, 'l'));
  perform pg_temp.patch('public.admin_list(bigint,text,text,int,int)', 'where l.id = p_id)', 'where l.id = p_id and ' || format(v_list, 'l') || ')');
  perform pg_temp.patch('public.admin_list(bigint,text,text,int,int)', 'status = ''draft''', 'status in (''draft'', ''unchecked'')');
  perform pg_temp.patch('public.admin_find(text,text)', 'e.status <> ''merged''', 'e.status <> ''merged'' and ' || format(v_thing, 'e'));
  perform pg_temp.patch('public.admin_match(text[],text)', 'e.status <> ''merged''', 'e.status <> ''merged'' and ' || format(v_thing, 'e'));
  perform pg_temp.patch('public.admin_doubles(bigint)', 'd.status <> ''merged''', 'd.status <> ''merged'' and ' || format(v_thing, 'd'));
  perform pg_temp.patch('public.admin_entity(bigint)', 'join public.lists l on l.id = m.list_id', 'join public.lists l on l.id = m.list_id and ' || format(v_list, 'l'));
  perform pg_temp.patch('public.admin_entity(bigint)', 'where e.id = p_id)', 'where e.id = p_id and ' || format(v_thing, 'e') || ')');
  -- Following your own list says nothing about how popular it is.
  perform pg_temp.patch('public.list_follower_counts(bigint[])', 'f.list_id = any(p_list_ids)',
    'f.list_id = any(p_list_ids) and not exists (select 1 from public.lists mine where mine.id = f.list_id and mine.owner_id = f.user_id)');
end $$;
drop function pg_temp.patch(regprocedure, text, text);

-- Function access. Supabase grants every new function to everyone, so take that back first.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('settle_added', 'is_my_thing', 'refresh_list', 'own_list', 'free_slug', 'list_category', 'addable_category', 'put_on_own_list',
      'note_own_edit', 'send_back', 'list_own_details', 'write_list_details', 'followers_for_check', 'queue_when_followed', 'list_followed', 'my_ask_check', 'my_new_list', 'my_save_list', 'my_list_add', 'my_list_remove', 'my_list_move', 'my_delete_list', 'my_save_thing',
      'my_own_list', 'my_match', 'admin_list_changes')
  loop execute format('revoke execute on function %s from public, anon, authenticated', f); end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('is_my_thing', 'my_ask_check', 'my_new_list', 'my_save_list', 'my_list_add', 'my_list_remove', 'my_list_move', 'my_delete_list', 'my_save_thing',
      'my_own_list', 'my_match', 'admin_list_changes')
  loop execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
