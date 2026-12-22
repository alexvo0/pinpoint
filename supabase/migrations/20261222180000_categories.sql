-- Categories are edited in the back-end (Alex, 22 Dec 2026: "Categories first").
-- A category keeps its key for good; code, imports and seeds use the key. Name, words, icon, themes and log
-- details are data, changed on /admin/categories, and the seed files only fill in categories that have none.

-- Give up instead of making the app wait behind an import.
set lock_timeout = '5s';

alter table public.entity_types
  add column plural text,
  add column icon text,
  add column hue text,
  add column merged_into_id int references public.entity_types(id),
  add constraint entity_types_not_into_itself check (merged_into_id <> id);
create index entity_types_merged_into_idx on public.entity_types (merged_into_id);
alter table public.catalogue_edits add column category_id int references public.entity_types(id) on delete set null;
create index catalogue_edits_category_idx on public.catalogue_edits (category_id);

-- "The category" is something to suggest too.
alter table public.suggestions drop constraint suggestions_kind_check,
  add constraint suggestions_kind_check check (kind in ('name', 'place', 'fact', 'double', 'missing', 'not_here', 'text', 'category', 'other'));

-- Code and imports rely on these: places other things sit in, and World Heritage Sites with their parts.
create or replace function public.fixed_categories() returns text[]
language sql immutable set search_path = '' as $$ select array['continent', 'country', 'territory', 'whs', 'whs_component'] $$;

create or replace function public.list_own_themes(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(t.key order by t.key) from public.list_themes lt join public.themes t on t.id = lt.theme_id where lt.list_id = p_id;
$$;

-- Every editable field of a category in one flat object. write_category_fields() takes the same shape.
create or replace function public.category_fields(p_id int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', t.name, 'plural', t.plural, 'icon', t.icon, 'hue', t.hue,
    'logged', t.status_labels ->> 'logged', 'wishlisted', t.status_labels ->> 'wishlisted', 'repeatable', t.repeatable,
    'shown_under', (select u.key from public.entity_types u where u.id = t.shown_under_id),
    'themes', (select coalesce(jsonb_agg(h.key order by h.key), '[]') from public.entity_type_themes x join public.themes h on h.id = x.theme_id where x.entity_type_id = t.id),
    'details', (select coalesce(jsonb_agg(jsonb_build_object('key', f.field_key, 'place', f.placement, 'label', f.label_override, 'options', f.options_override)
        order by f.placement = 'button', f.position, f.field_key), '[]') from public.entity_type_log_fields f where f.entity_type_id = t.id))
  from public.entity_types t where t.id = p_id;
$$;

create or replace function public.write_category_fields(p_id int, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; s text; v_under int;
begin
  for k, v in select key, value from jsonb_each(p_fields) loop
    s := nullif(trim(v #>> '{}'), '');
    if k = 'name' then
      if length(coalesce(s, '')) not between 1 and 60 then raise exception 'Give the category a name'; end if;
      if exists (select 1 from public.entity_types where id <> p_id and lower(name) = lower(s) and merged_into_id is null) then
        raise exception 'There is a category with that name already';
      end if;
      update public.entity_types set name = s where id = p_id;
    elsif k = 'plural' then update public.entity_types set plural = left(s, 60) where id = p_id;
    elsif k = 'icon' then update public.entity_types set icon = left(s, 40) where id = p_id;
    elsif k = 'hue' then update public.entity_types set hue = left(s, 40) where id = p_id;
    elsif k in ('logged', 'wishlisted') then
      if length(coalesce(s, '')) not between 1 and 30 then raise exception 'Both words of the log are needed, up to 30 letters'; end if;
      update public.entity_types set status_labels = jsonb_set(status_labels, array[k], to_jsonb(s)) where id = p_id;
    elsif k = 'repeatable' then update public.entity_types set repeatable = s::boolean where id = p_id;
    elsif k = 'shown_under' then
      v_under := null;
      if s is not null then
        select id into v_under from public.entity_types where key = s and id <> p_id and shown_under_id is null and merged_into_id is null;
        if v_under is null then raise exception 'Pick a category that stands on its own'; end if;
        if exists (select 1 from public.entity_types where shown_under_id = p_id) then raise exception 'Another category is shown under this one'; end if;
      end if;
      update public.entity_types set shown_under_id = v_under where id = p_id;
    elsif k = 'themes' then
      if exists (select 1 from jsonb_array_elements_text(v) x where not exists (select 1 from public.themes where key = x)) then raise exception 'Unknown theme'; end if;
      delete from public.entity_type_themes where entity_type_id = p_id;
      insert into public.entity_type_themes (entity_type_id, theme_id) select p_id, id from public.themes where v ? key;
    elsif k = 'details' then
      -- The register (log_field_defs) says which log details exist. A category only switches them on and off.
      if exists (select 1 from jsonb_array_elements(v) x where not exists (select 1 from public.log_field_defs where key = x ->> 'key')) then
        raise exception 'Unknown log detail';
      end if;
      delete from public.entity_type_log_fields where entity_type_id = p_id;
      insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, label_override, options_override)
        select p_id, x ->> 'key', x ->> 'place', o, nullif(trim(x ->> 'label'), ''), nullif(x -> 'options', 'null')
        from jsonb_array_elements(v) with ordinality t(x, o);
    else raise exception 'Unknown field %', k;
    end if;
  end loop;
end $$;

create or replace function public.note_category(p_action text, p_id int, p_title text, p_detail text, p_before jsonb) returns bigint
language sql security definer set search_path = '' as $$
  insert into public.catalogue_edits (actor, action, category_id, title, detail, before)
  values (auth.uid(), p_action, p_id, p_title, p_detail, p_before) returning id;
$$;

create or replace function public.admin_save_category(p_key text, p_fields jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id int; v_old jsonb; v_changed jsonb; v_edit bigint;
begin
  perform public.require_admin();
  select id into v_id from public.entity_types where key = p_key and merged_into_id is null for update;
  if v_id is null then raise exception 'That category does not exist'; end if;
  v_old := public.category_fields(v_id);
  if jsonb_typeof(p_fields -> 'themes') = 'array' then p_fields := jsonb_set(p_fields, '{themes}',
    (select coalesce(jsonb_agg(distinct x order by x), '[]') from jsonb_array_elements_text(p_fields -> 'themes') x)); end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v_changed from jsonb_each(p_fields) where value is distinct from coalesce(v_old -> key, 'null');
  if v_changed = '{}' then return null; end if;
  v_edit := public.note_category('edit_category', v_id, v_old ->> 'name',
    (select string_agg(case key when 'details' then 'log details' when 'hue' then 'colour' when 'logged' then 'word for done' when 'wishlisted' then 'word for later'
      else replace(key, '_', ' ') end, ', ' order by key) from jsonb_each(v_changed)),
    jsonb_build_object('fields', (select jsonb_object_agg(key, coalesce(v_old -> key, 'null')) from jsonb_each(v_changed))));
  perform public.write_category_fields(v_id, v_changed);
  return v_edit;
end $$;

-- Returns the key of the new category. The key never changes afterwards; the name can.
create or replace function public.admin_new_category(p_name text, p_place boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id int; v_key text; v_base text; n int := 1;
begin
  perform public.require_admin();
  v_base := coalesce(nullif(replace(public.slugify(coalesce(p_name, '')), '-', '_'), ''), 'category'); v_key := v_base;
  while exists (select 1 from public.entity_types where key = v_key) loop n := n + 1; v_key := v_base || '_' || n; end loop;
  insert into public.entity_types (key, name, primitive, repeatable, status_labels)
    values (v_key, v_key, case when p_place then 'place' else 'work' end::public.entity_primitive, true,
      case when p_place then '{"logged":"Been here","wishlisted":"Want to go"}' else '{"logged":"Done","wishlisted":"For later"}' end::jsonb) returning id into v_id;
  perform public.write_category_fields(v_id, jsonb_build_object('name', p_name, 'details', '[{"key":"date","place":"first"},{"key":"photos","place":"button"},
    {"key":"companions","place":"button"},{"key":"note","place":"button"},{"key":"visibility","place":"button"}]'::jsonb));
  perform public.note_category('new_category', v_id, trim(p_name), null, '{}');
  return v_key;
end $$;

-- Everything in one category moves to another. Logs stay with their things. The empty category is kept,
-- hidden, so that imports that name it still find their way and undo can bring it back.
create or replace function public.admin_merge_category(p_from text, p_into text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a public.entity_types; b public.entity_types; v_things jsonb; v_cats jsonb; v_under jsonb;
begin
  perform public.require_admin();
  select * into a from public.entity_types where key = p_from and merged_into_id is null for update;
  select * into b from public.entity_types where key = p_into and merged_into_id is null for update;
  if a.id is null or b.id is null or a.id = b.id then raise exception 'Pick two different categories'; end if;
  if p_from = 'city' or p_from = any(public.fixed_categories()) or p_into = any(public.fixed_categories()) then
    raise exception 'The app relies on this category, so it cannot be merged';
  end if;
  select coalesce(jsonb_agg(id), '[]') into v_under from public.entity_types where shown_under_id = a.id and id <> b.id;
  if v_under <> '[]' and (b.shown_under_id is not null and b.shown_under_id <> a.id) then raise exception 'Pick a category that stands on its own'; end if;
  if b.shown_under_id = a.id then raise exception '% is shown under this one. Change that first', b.name; end if;
  update public.entity_types set shown_under_id = b.id where v_under @> to_jsonb(id);
  with u as (update public.entities set entity_type_id = b.id where entity_type_id = a.id returning id)
    select coalesce(jsonb_agg(id), '[]') into v_things from u;
  with u as (update public.catalogues set entity_type_id = b.id where entity_type_id = a.id returning id)
    select coalesce(jsonb_agg(id), '[]') into v_cats from u;
  update public.entity_types set merged_into_id = b.id, shown_under_id = null where id = a.id;
  return public.note_category('merge_category', a.id, a.name, 'merged into ' || b.name,
    jsonb_build_object('into', b.id, 'things', v_things, 'catalogues', v_cats, 'under', v_under, 'shown_under', a.shown_under_id));
end $$;

-- An import that still names a merged category puts its new things where that category went.
create or replace function public.follow_merged_category() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_into int;
begin
  loop
    select merged_into_id into v_into from public.entity_types where id = new.entity_type_id;
    exit when v_into is null;
    new.entity_type_id := v_into;
  end loop;
  return new;
end $$;
create trigger entities_follow_merged_category before insert on public.entities
  for each row execute function public.follow_merged_category();

create or replace function public.admin_categories() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'fixed', t.key = 'city' or t.key = any(public.fixed_categories()),
      'fields', public.category_fields(t.id), 'things', coalesce(e.n, 0), 'lists', coalesce(l.n, 0)) order by lower(t.name)), '[]')
    from public.entity_types t
    left join (select entity_type_id, count(*) as n from public.entities where status <> 'merged' group by 1) e on e.entity_type_id = t.id
    left join (select c.entity_type_id, count(*) as n from public.lists x join public.catalogues c on c.id = x.catalogue_id
      where x.derived_from_entity_id is null group by 1) l on l.entity_type_id = t.id
    where t.merged_into_id is null);
end $$;

-- The themes a list has of its own (null: it follows its category), for the list editor.
create or replace function public.admin_list_themes(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return public.list_own_themes(p_id);
end $$;

-- Changed functions: the category of a thing and of a list, and the themes of a list. The rest of each is as it was.

create or replace function public.entity_fields(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', e.canonical_name, 'place', jsonb_build_array(e.lat, e.lng), 'summary', e.summary,
           'category', (select key from public.entity_types where id = e.entity_type_id),
           'countries', public.entity_country_codes(e.id), 'aliases', public.entity_alias_names(e.id))
         || coalesce((select jsonb_object_agg('a.' || key, value) from jsonb_each(e.attributes)), '{}')
  from public.entities e where e.id = p_id;
$$;

-- Writes fields as given. A null removes an attribute.
create or replace function public.write_entity_fields(p_id bigint, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb;
begin
  for k, v in select key, value from jsonb_each(p_fields) loop
    if k = 'name' then
      if length(trim(coalesce(v #>> '{}', ''))) not between 1 and 200 then raise exception 'A name is needed'; end if;
      update public.entities set canonical_name = trim(v #>> '{}'), slug = public.slugify(v #>> '{}') where id = p_id;
    elsif k = 'summary' then
      update public.entities set summary = nullif(trim(v #>> '{}'), '') where id = p_id;
    elsif k = 'place' then
      if (v ->> 0) is null <> ((v ->> 1) is null) then raise exception 'Give both latitude and longitude, or neither'; end if;
      if abs((v ->> 0)::float8) > 90 or abs((v ->> 1)::float8) > 180 then raise exception 'That place is not on the map'; end if;
      update public.entities set lat = (v ->> 0)::float8, lng = (v ->> 1)::float8 where id = p_id;
    elsif k = 'aliases' then
      delete from public.entity_aliases where entity_id = p_id
        and lower(alias) not in (select lower(trim(x)) from jsonb_array_elements_text(v) x);
      insert into public.entity_aliases (entity_id, alias, source)
        select distinct on (lower(trim(x))) p_id, trim(x), 'pinpoint' from jsonb_array_elements_text(v) x where trim(x) <> ''
        on conflict do nothing;
    elsif k = 'countries' then
      if exists (select 1 from public.containment_edges where parent_id = p_id and kind = 'component') then
        raise exception 'The countries of this one follow from its parts';
      end if;
      if exists (select 1 from jsonb_array_elements_text(v) x
                 where not exists (select 1 from public.entities c where c.source = 'iso3166' and c.natural_key = x)) then
        raise exception 'Unknown country';
      end if;
      delete from public.containment_edges ce using public.entities c
        where ce.child_id = p_id and ce.kind = 'geographic' and c.id = ce.parent_id and c.source = 'iso3166'
          and not v ? c.natural_key;
      insert into public.containment_edges (child_id, parent_id, kind)
        select p_id, public.resolve_entity(c.id), 'geographic' from public.entities c
        where c.source = 'iso3166' and v ? c.natural_key and c.id <> p_id
        on conflict do nothing;
      perform public.refresh_entities(array[p_id]);
    elsif k ~ '^a\.[A-Za-z0-9_]{1,60}$' then
      update public.entities set attributes = case when v = 'null' then attributes - substr(k, 3)
        else jsonb_set(attributes, array[substr(k, 3)], v) end where id = p_id;
    else
      raise exception 'Unknown field %', k;
    end if;
  end loop;
  update public.entities set updated_at = now() where id = p_id;
end $$;

create or replace function public.write_entity_fields(p_id bigint, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb;
begin
  for k, v in select key, value from jsonb_each(p_fields) loop
    if k = 'name' then
      if length(trim(coalesce(v #>> '{}', ''))) not between 1 and 200 then raise exception 'A name is needed'; end if;
      update public.entities set canonical_name = trim(v #>> '{}'), slug = public.slugify(v #>> '{}') where id = p_id;
    elsif k = 'summary' then
      update public.entities set summary = nullif(trim(v #>> '{}'), '') where id = p_id;
    elsif k = 'category' then
      if v #>> '{}' = any(public.fixed_categories()) or exists (select 1 from public.entities e join public.entity_types t on t.id = e.entity_type_id
          where e.id = p_id and t.key = any(public.fixed_categories())) then
        raise exception 'Countries, continents and World Heritage Sites keep their category';
      end if;
      if not exists (select 1 from public.entity_types where key = v #>> '{}' and merged_into_id is null) then raise exception 'Pick a category'; end if;
      update public.entities set entity_type_id = (select id from public.entity_types where key = v #>> '{}') where id = p_id;
    elsif k = 'place' then
      if (v ->> 0) is null <> ((v ->> 1) is null) then raise exception 'Give both latitude and longitude, or neither'; end if;
      if abs((v ->> 0)::float8) > 90 or abs((v ->> 1)::float8) > 180 then raise exception 'That place is not on the map'; end if;
      update public.entities set lat = (v ->> 0)::float8, lng = (v ->> 1)::float8 where id = p_id;
    elsif k = 'aliases' then
      delete from public.entity_aliases where entity_id = p_id
        and lower(alias) not in (select lower(trim(x)) from jsonb_array_elements_text(v) x);
      insert into public.entity_aliases (entity_id, alias, source)
        select distinct on (lower(trim(x))) p_id, trim(x), 'pinpoint' from jsonb_array_elements_text(v) x where trim(x) <> ''
        on conflict do nothing;
    elsif k = 'countries' then
      if exists (select 1 from public.containment_edges where parent_id = p_id and kind = 'component') then
        raise exception 'The countries of this one follow from its parts';
      end if;
      if exists (select 1 from jsonb_array_elements_text(v) x
                 where not exists (select 1 from public.entities c where c.source = 'iso3166' and c.natural_key = x)) then
        raise exception 'Unknown country';
      end if;
      delete from public.containment_edges ce using public.entities c
        where ce.child_id = p_id and ce.kind = 'geographic' and c.id = ce.parent_id and c.source = 'iso3166'
          and not v ? c.natural_key;
      insert into public.containment_edges (child_id, parent_id, kind)
        select p_id, public.resolve_entity(c.id), 'geographic' from public.entities c
        where c.source = 'iso3166' and v ? c.natural_key and c.id <> p_id
        on conflict do nothing;
      perform public.refresh_entities(array[p_id]);
    elsif k ~ '^a\.[A-Za-z0-9_]{1,60}$' then
      update public.entities set attributes = case when v = 'null' then attributes - substr(k, 3)
        else jsonb_set(attributes, array[substr(k, 3)], v) end where id = p_id;
    else
      raise exception 'Unknown field %', k;
    end if;
  end loop;
  update public.entities set updated_at = now() where id = p_id;
end $$;

create or replace function public.admin_save_entity(p_id bigint, p_fields jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_changed jsonb; v_over jsonb; v_source text; k text; v_edit bigint;
begin
  perform public.require_admin();
  select overrides, source into v_over, v_source from public.entities where id = p_id for update;
  if not found then raise exception 'That thing does not exist'; end if;
  v_old := public.entity_fields(p_id);
  -- In the order entity_fields gives, so that the same set never looks like a change.
  if p_fields ? 'aliases' then p_fields := jsonb_set(p_fields, '{aliases}',
    (select coalesce(jsonb_agg(x order by lower(x)), '[]') from jsonb_array_elements_text(p_fields -> 'aliases') x)); end if;
  if p_fields ? 'countries' then p_fields := jsonb_set(p_fields, '{countries}',
    (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements_text(p_fields -> 'countries') x)); end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v_changed
  from jsonb_each(p_fields) where value is distinct from coalesce(v_old -> key, 'null');
  if v_changed = '{}' then return null; end if;

  v_edit := public.note_edit('edit_entity', p_id, null, v_old ->> 'name',
    (select string_agg(case when key like 'a.%' then replace(substr(key, 3), '_', ' ') else key end, ', ' order by key) from jsonb_each(v_changed)),
    jsonb_build_object('overrides', v_over, 'fields',
      (select jsonb_object_agg(key, coalesce(v_old -> key, 'null')) from jsonb_each(v_changed))));
  perform public.write_entity_fields(p_id, v_changed);

  -- Things made here have no source that could overwrite them. Imports never write a summary or a category.
  if v_source <> 'pinpoint' then
    for k in select jsonb_object_keys(v_changed - array['summary', 'category']) loop
      if not v_over ? k then v_over := v_over || jsonb_build_object(k, coalesce(v_old -> k, 'null')); end if;
      if v_over -> k = v_changed -> k then v_over := v_over - k; end if;
    end loop;
    update public.entities set overrides = v_over where id = p_id;
  end if;
  if v_changed ? 'countries' then perform public.recompute_touched(array[p_id]); end if;
  return v_edit;
end $$;

create or replace function public.new_entity(p_name text, p_type text, p_draft boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_type int;
begin
  select id into v_type from public.entity_types where key = p_type and merged_into_id is null;
  if v_type is null then raise exception 'Unknown category'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 200 then raise exception 'A name is needed'; end if;
  insert into public.entities (entity_type_id, canonical_name, slug, source, status)
    values (v_type, trim(p_name), public.slugify(p_name), 'pinpoint',
            case when p_draft then 'draft' else 'active' end::public.entity_status)
    returning id into v_id;
  update public.entities set natural_key = v_id::text where id = v_id;
  perform public.refresh_entities(array[v_id]);
  return v_id;
end $$;

create or replace function public.admin_new_list(p_name text, p_type text, p_items jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_list bigint; v_cat int; v_type int; v_slug text; v_base text; n int := 1; x jsonb; v_id bigint; v_new bigint[] := '{}'; v_ids bigint[] := '{}';
begin
  perform public.require_admin();
  if length(trim(coalesce(p_name, ''))) not between 1 and 120 then raise exception 'Give the list a name'; end if;
  select id into v_type from public.entity_types where key = p_type and merged_into_id is null;
  if v_type is null then raise exception 'Pick a category'; end if;
  if jsonb_array_length(p_items) > 2000 then raise exception 'At most 2,000 names at a time'; end if;
  v_base := coalesce(nullif(public.slugify(p_name), ''), 'list'); v_slug := v_base;
  while exists (select 1 from public.lists where slug = v_slug) loop n := n + 1; v_slug := v_base || '-' || n; end loop;
  -- The category of a list comes from its catalogue. Catalogues are public, so its name gives nothing away.
  insert into public.catalogues (key, name, entity_type_id, size_class)
    values ('made_' || replace(gen_random_uuid()::text, '-', ''), 'Made in the back-end', v_type, 'finite') returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility) values (v_cat, trim(p_name), v_slug, 'manual', 'private')
    returning id into v_list;
  for x in select value from jsonb_array_elements(p_items) loop
    if x ->> 'id' is not null then v_id := public.resolve_entity((x ->> 'id')::bigint);
    else v_id := public.new_entity(x ->> 'name', p_type, true); v_new := v_new || v_id; end if;
    v_ids := v_ids || v_id;
  end loop;
  insert into public.list_members (list_id, entity_id, ordinal, pinned)
    select v_list, id, min(o), true from unnest(v_ids) with ordinality t(id, o) group by id;
  perform public.refresh_entities(v_ids) where cardinality(v_ids) > 0;
  perform public.recompute_touched(v_ids, v_list);
  perform public.note_edit('new_list', null, v_list, trim(p_name), cardinality(v_ids) || ' things, as a draft', jsonb_build_object('new', to_jsonb(v_new)));
  return v_list;
end $$;

create or replace function public.admin_save_list(p_id bigint, p_fields jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_old jsonb; v_changed jsonb; v_type text; v_cat int; v_edit bigint;
begin
  perform public.require_admin();
  select * into l from public.lists where id = p_id for update;
  if l.id is null then raise exception 'That list does not exist'; end if;
  if exists (select 1 from jsonb_object_keys(p_fields) k where k not in ('name', 'description', 'default_order', 'category',
      'maker_org_id', 'based_on_org_id', 'based_on_note', 'based_on_url', 'themes')) then
    raise exception 'Unknown field';
  end if;
  select t.key into v_type from public.catalogues c join public.entity_types t on t.id = c.entity_type_id where c.id = l.catalogue_id;
  -- Themes of its own, or null when the list follows its category.
  v_old := to_jsonb(l) || jsonb_build_object('category', v_type, 'themes', public.list_own_themes(p_id));
  if jsonb_typeof(p_fields -> 'themes') = 'array' then p_fields := jsonb_set(p_fields, '{themes}',
    coalesce((select jsonb_agg(distinct x order by x) from jsonb_array_elements_text(p_fields -> 'themes') x), 'null')); end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v_changed
  from jsonb_each(p_fields) where value is distinct from coalesce(v_old -> key, 'null');
  if v_changed = '{}' then return null; end if;
  if v_changed ? 'name' and length(trim(coalesce(v_changed ->> 'name', ''))) not between 1 and 120 then raise exception 'Give the list a name'; end if;
  if v_changed ->> 'based_on_url' !~ '^https?://' then raise exception 'A link starts with https://'; end if;
  if v_changed ? 'category' then
    select id into v_cat from public.entity_types where key = v_changed ->> 'category' and merged_into_id is null;
    if v_cat is null then raise exception 'Pick a category'; end if;
    -- Imports never write the category of a catalogue, so a choice made here stays.
    if (select count(*) from public.lists where catalogue_id = l.catalogue_id) <> 1 then
      raise exception 'Other lists share the category of this one, so it stays';
    end if;
    update public.catalogues set entity_type_id = v_cat where id = l.catalogue_id;
  end if;
  if v_changed ? 'themes' then
    if exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(v_changed -> 'themes') = 'array' then v_changed -> 'themes' else '[]' end) x
               where not exists (select 1 from public.themes where key = x)) then raise exception 'Unknown theme'; end if;
    delete from public.list_themes where list_id = p_id;
    insert into public.list_themes (list_id, theme_id)
      select p_id, id from public.themes where jsonb_typeof(v_changed -> 'themes') = 'array' and v_changed -> 'themes' ? key;
  end if;
  update public.lists set
    org_approved_at = case when v_changed ?| array['category', 'themes'] then null else org_approved_at end,
    name = case when v_changed ? 'name' then trim(v_changed ->> 'name') else name end,
    description = case when v_changed ? 'description' then nullif(trim(v_changed ->> 'description'), '') else description end,
    default_order = case when v_changed ? 'default_order' then v_changed ->> 'default_order' else default_order end,
    maker_org_id = case when v_changed ? 'maker_org_id' then (v_changed ->> 'maker_org_id')::bigint else maker_org_id end,
    based_on_org_id = case when v_changed ? 'based_on_org_id' then (v_changed ->> 'based_on_org_id')::bigint else based_on_org_id end,
    based_on_note = case when v_changed ? 'based_on_note' then nullif(trim(v_changed ->> 'based_on_note'), '') else based_on_note end,
    based_on_url = case when v_changed ? 'based_on_url' then nullif(trim(v_changed ->> 'based_on_url'), '') else based_on_url end
  where id = p_id;
  v_edit := public.note_edit('edit_list', null, p_id, l.name,
    (select string_agg(replace(key, '_', ' '), ', ' order by key) from jsonb_each(v_changed)),
    jsonb_build_object('fields', (select jsonb_object_agg(key, coalesce(v_old -> key, 'null')) from jsonb_each(v_changed))));
  return v_edit;
end $$;

create or replace function public.admin_undo(p_edit bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.catalogue_edits; b jsonb; v_ids bigint[]; v_from bigint; v_edit bigint;
begin
  perform public.require_admin();
  select * into h from public.catalogue_edits where id = p_edit for update;
  if h.id is null or h.undone_at is not null then raise exception 'This was undone already'; end if;
  b := h.before;
  -- Putting back an old value over a newer edit would lose the newer one.
  if exists (
    select 1 from public.catalogue_edits n
    where n.id > h.id and n.undone_at is null
      and case
        when h.action in ('edit_entity', 'edit_list') then n.action = h.action
          and n.entity_id is not distinct from h.entity_id and n.list_id is not distinct from h.list_id
          and exists (select 1 from jsonb_object_keys(n.before -> 'fields') k where (b -> 'fields') ? k)
        when h.action = 'merge' then n.action = 'merge' and (n.entity_id = h.entity_id or (n.before ->> 'from')::bigint = h.entity_id)
        when h.action in ('live', 'offline') then n.list_id = h.list_id and n.action in ('live', 'offline')
        when h.action in ('approve', 'decline') then n.list_id = h.list_id and n.action in ('approve', 'decline')
        when h.action in ('org_approve', 'org_unapprove') then n.list_id = h.list_id and n.action in ('org_approve', 'org_unapprove')
        when h.action in ('list_add', 'list_remove') then n.list_id = h.list_id and n.action in ('list_add', 'list_remove')
          and (n.entity_id = h.entity_id or n.before -> 'added' @> to_jsonb(h.entity_id) or b -> 'added' @> to_jsonb(n.entity_id))
        when h.action = 'list_order' then n.list_id = h.list_id and n.action = 'list_order'
        when h.action = 'new_list' then n.list_id = h.list_id
        when h.action = 'edit_category' then n.category_id = h.category_id and (n.action = 'merge_category'
          or n.action = 'edit_category' and exists (select 1 from jsonb_object_keys(n.before -> 'fields') k where (b -> 'fields') ? k))
        when h.action = 'new_category' then n.category_id = h.category_id
        when h.action = 'merge_category' then n.action = 'merge_category' and (n.category_id in (h.category_id, (b ->> 'into')::int)
          or (n.before ->> 'into')::int = h.category_id)
        else false end
  ) then raise exception 'Something newer builds on this. Undo that first'; end if;

  if h.action = 'edit_entity' then
    perform public.write_entity_fields(h.entity_id, b -> 'fields');
    -- Only the locks of the fields put back now; other fields may have been changed since.
    update public.entities e set overrides = (e.overrides - array(select jsonb_object_keys(b -> 'fields')))
      || coalesce((select jsonb_object_agg(key, value) from jsonb_each(b -> 'overrides') where (b -> 'fields') ? key), '{}')
    where e.id = h.entity_id;
    if (b -> 'fields') ? 'countries' then perform public.recompute_touched(array[h.entity_id]); end if;
  elsif h.action = 'merge' then
    v_from := (b ->> 'from')::bigint;
    update public.entity_merges set unmerged_at = now(), unmerged_by = auth.uid() where merged_id = v_from;
    update public.entities set status = (b ->> 'status')::public.entity_status where id = v_from;
    delete from public.list_members where entity_id = h.entity_id and b -> 'added' @> to_jsonb(list_id);
    insert into public.list_members select * from jsonb_populate_recordset(null::public.list_members, b -> 'members') on conflict do nothing;
    if (b ->> 'alias')::boolean then
      delete from public.entity_aliases a using public.entities e where e.id = v_from and a.entity_id = h.entity_id and lower(a.alias) = lower(e.canonical_name);
    end if;
    perform public.refresh_entities(array[v_from, h.entity_id]);
    perform public.recompute_touched(array[v_from, h.entity_id]);
  elsif h.action = 'edit_list' then
    -- In two steps: an update never sees a row that its own condition adds, so the extra edit stayed open.
    v_edit := public.admin_save_list(h.list_id, b -> 'fields');
    update public.catalogue_edits set undone_at = now() where id = v_edit;
  elsif h.action in ('live', 'offline') then
    update public.lists set visibility = (b ->> 'visibility')::public.list_visibility, is_official = (b ->> 'is_official')::boolean where id = h.list_id;
    update public.entities set status = 'draft' where status = 'active' and b -> 'activated' @> to_jsonb(id)
      and not exists (select 1 from public.logs where entity_id = public.entities.id);
  elsif h.action in ('approve', 'decline') then
    update public.lists set review_state = b ->> 'review_state', reviewed_at = (b ->> 'reviewed_at')::timestamptz,
      reviewed_by = (b ->> 'reviewed_by')::uuid where id = h.list_id;
  elsif h.action in ('org_approve', 'org_unapprove') then
    update public.lists set org_approved_at = (b ->> 'org_approved_at')::timestamptz where id = h.list_id;
  elsif h.action = 'list_add' then
    select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(b -> 'added') x;
    delete from public.list_members where list_id = h.list_id and entity_id = any(v_ids) and not b -> 'excluded' @> to_jsonb(entity_id);
    update public.list_members set excluded = true where list_id = h.list_id and entity_id = any(v_ids);
    perform public.drop_unused(b -> 'new');
    perform public.refresh_entities(v_ids);
    perform public.recompute_touched(v_ids, h.list_id);
  elsif h.action = 'list_remove' then
    update public.list_members set excluded = false where list_id = h.list_id and entity_id = h.entity_id;
    perform public.refresh_entities(array[h.entity_id]);
    perform public.recompute_touched(array[h.entity_id], h.list_id);
  elsif h.action = 'list_order' then
    update public.list_members set rank = (b -> 'ranks' ->> entity_id::text)::int where list_id = h.list_id;
    update public.lists set order_locked = (b ->> 'locked')::boolean where id = h.list_id;
  elsif h.action = 'new_list' then
    if exists (select 1 from public.lists where id = h.list_id and visibility <> 'private') then raise exception 'Take the list offline first'; end if;
    declare v_cat int; begin
      delete from public.lists where id = h.list_id returning catalogue_id into v_cat;
      delete from public.catalogues where id = v_cat;
    end;
    perform public.drop_unused(b -> 'new');
  elsif h.action = 'edit_category' then
    perform public.write_category_fields(h.category_id, b -> 'fields');
  elsif h.action = 'new_category' then
    if exists (select 1 from public.entities where entity_type_id = h.category_id)
       or exists (select 1 from public.catalogues where entity_type_id = h.category_id) then
      raise exception 'This category is in use. Merge it into another one instead';
    end if;
    delete from public.entity_types where id = h.category_id;
  elsif h.action = 'merge_category' then
    update public.entity_types set merged_into_id = null, shown_under_id = (b ->> 'shown_under')::int where id = h.category_id;
    update public.entity_types set shown_under_id = h.category_id where b -> 'under' @> to_jsonb(id);
    update public.entities e set entity_type_id = h.category_id from jsonb_array_elements_text(b -> 'things') x
      where e.id = x::bigint and e.entity_type_id = (b ->> 'into')::int;
    update public.catalogues c set entity_type_id = h.category_id from jsonb_array_elements_text(b -> 'catalogues') x
      where c.id = x::int and c.entity_type_id = (b ->> 'into')::int;
  else
    raise exception 'This cannot be undone';
  end if;
  update public.catalogue_edits set undone_at = now() where id = p_edit;
end $$;

-- Function access. Supabase grants every new function to everyone, so take that back first.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('fixed_categories', 'list_own_themes', 'category_fields', 'write_category_fields', 'note_category', 'follow_merged_category',
      'admin_save_category', 'admin_new_category', 'admin_merge_category', 'admin_categories', 'admin_list_themes')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if f::text like 'admin\_%' or f::text like 'public.admin\_%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;

-- What Alex chose on 22 Dec 2026 ----------------------------------------------------------
update public.entity_types set name = 'City', plural = 'cities' where key = 'city';
update public.entity_types set name = 'Landmark', plural = 'landmarks' where key = 'wonder';
update public.entity_types set name = 'Chain restaurant', plural = 'restaurants' where key = 'mcdonalds';
-- For what fits nowhere else. In no theme: a list with these things gets its own.
insert into public.entity_types (key, name, plural, primitive, repeatable, status_labels, icon, hue)
  values ('other', 'Something else', 'things', 'work', true, '{"logged":"Done","wishlisted":"For later"}', 'Shapes', 'any')
  on conflict (key) do nothing;
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position)
  select t.id, d.key, d.place, d.pos
  from (values ('other', 'date', 'first', 1), ('other', 'photos', 'button', 2), ('other', 'companions', 'button', 3), ('other', 'note', 'button', 4), ('other', 'visibility', 'button', 5),
    -- Stars for musicals come before the theatre. A note for cars, cities and sights.
    ('musical', 'rating', 'first', 0), ('car', 'note', 'button', 5), ('city', 'note', 'button', 4), ('whs', 'note', 'button', 3),
    ('whs_component', 'note', 'button', 3), ('national_park', 'note', 'button', 3), ('wonder', 'note', 'button', 3)) as d(type_key, key, place, pos)
  join public.entity_types t on t.key = d.type_key
  join public.log_field_defs r on r.key = d.key
  on conflict do nothing;
update public.log_field_defs set description = 'Stars 0.5 to 5 in half steps, stored 1 to 10, shown with a word. Which categories have them is set per category.' where key = 'rating';
