-- The back-end changes the photo of a thing, and asks about the city when a place moves far away (Alex, 29 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- Photos ----------------------------------------------------------------------
-- by_hand: put there, cropped or replaced in the back-end, so an import leaves it alone. An uploaded one has no source
-- and no licence: whether it may be used is looked at before a list becomes official (Alex, 29 Dec 2026).
-- An iPhone can't make WebP, so a photo from there is a JPEG.
alter table public.entity_images
  add column by_hand boolean not null default false,
  add column format text not null default 'webp' check (format in ('webp', 'jpg')),
  alter column source_url drop not null,
  alter column licence drop not null,
  drop constraint entity_images_credit,
  add constraint entity_images_credit check (by_hand or (source_url is not null and licence is not null
    and (kind <> 'photo' or licence in ('CC0', 'Public domain') or (author is not null and licence_url is not null))));

update storage.buckets set allowed_mime_types = array['image/webp', 'image/jpeg'] where id = 'entity-images';
-- <thing>/<made-up name>/<size>.<format>. Nobody can replace or remove a file: undo needs the old one.
create policy "things get photos from the back-end" on storage.objects for insert to authenticated
  with check (bucket_id = 'entity-images' and name ~ '^[0-9]{1,18}/[0-9a-f-]{36}/[0-9]{1,4}\.(webp|jpg)$' and (select public.is_admin()));

-- {path, size, format, x, y}: another photo. {x, y}: the same one, cropped elsewhere. null: no photo.
create function public.admin_save_photo(p_id bigint, p_photo jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_old public.entity_images; v_what text; v_size int := (p_photo ->> 'size')::int;
  v_x real := coalesce((p_photo ->> 'x')::real, 0.5); v_y real := coalesce((p_photo ->> 'y')::real, 0.5);
begin
  perform public.require_admin();
  p_photo := nullif(p_photo, 'null');
  select canonical_name into v_name from public.entities where id = p_id and status not in ('merged', 'retired') for update;
  if not found then raise exception 'That thing does not exist'; end if;
  select * into v_old from public.entity_images where entity_id = p_id;
  if not (v_x between 0 and 1 and v_y between 0 and 1) then raise exception 'That crop is outside the photo'; end if;

  if p_photo ? 'path' then
    if p_photo ->> 'path' !~ ('^' || p_id || '/[0-9a-f-]{36}$') or v_size is null or v_size not between 1 and 9999 then raise exception 'That photo did not arrive'; end if;
    v_what := case when v_old.kind = 'photo' then 'Another photo' else 'A photo' end;
    delete from public.entity_images where entity_id = p_id;
    insert into public.entity_images (entity_id, kind, storage_path, sizes, format, source, focus_x, focus_y, by_hand, checked_at)
      values (p_id, 'photo', p_photo ->> 'path', array[v_size], coalesce(p_photo ->> 'format', 'webp'), 'pinpoint', v_x, v_y, true, now());
  elsif v_old.kind is distinct from 'photo' then
    return null;
  elsif p_photo is not null then
    if (v_x, v_y) = (v_old.focus_x, v_old.focus_y) then return null; end if;
    v_what := 'The crop of the photo';
    update public.entity_images set focus_x = v_x, focus_y = v_y, by_hand = true where entity_id = p_id;
  else
    v_what := 'The photo is taken off';
    delete from public.entity_images where entity_id = p_id;
    -- The drawing of a country or a track comes back when a photo stood in its place.
    insert into public.entity_images select r.* from (
      select before -> 'photo' as was from public.catalogue_edits
      where entity_id = p_id and action = 'edit_photo' and before -> 'photo' ->> 'kind' in ('shape', 'outline') order by id desc limit 1) d
      cross join lateral jsonb_populate_record(null::public.entity_images, d.was) r;
  end if;
  return public.note_edit('edit_photo', p_id, null, v_name, v_what, jsonb_build_object('photo', case when v_old.id is not null then to_jsonb(v_old) end));
end $$;
revoke execute on function public.admin_save_photo(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.admin_save_photo(bigint, jsonb) to authenticated;

select pg_temp.put_in('public.admin_undo(bigint)', $a$elsif h.action = 'keep_both' then$a$, $a$elsif h.action = 'edit_photo' then
    delete from public.entity_images where entity_id = h.entity_id;
    insert into public.entity_images select * from jsonb_populate_record(null::public.entity_images, b -> 'photo') where jsonb_typeof(b -> 'photo') = 'object';
  elsif h.action = 'keep_both' then$a$);
-- A merge can take a photo along, so the two are undone in turn.
select pg_temp.put_in('public.admin_undo(bigint)', $a$when h.action = 'merge' then n.action = 'merge' and$a$,
  $a$when h.action = 'edit_photo' then n.action = 'edit_photo' and n.entity_id = h.entity_id
          or n.action = 'merge' and (n.entity_id = h.entity_id or (n.before ->> 'from')::bigint = h.entity_id)
        when h.action = 'merge' and n.action = 'edit_photo' then n.entity_id = h.entity_id and (b ->> 'photo')::boolean
        when h.action = 'merge' then n.action = 'merge' and$a$);

-- Cities ----------------------------------------------------------------------
-- The cities a thing is in, as a field like its countries: with history, undo and a source that waits. A thing that is
-- in a place without counting for it (an airport) has them in entity_locations.
create function public.entity_cities(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c.id::text order by c.id::text), '[]')
  from public.entities c join public.entity_types t on t.id = c.entity_type_id and t.key = 'city'
  where c.id in (select parent_id from public.containment_edges where child_id = p_id and kind = 'geographic'
                 union all select place_id from public.entity_locations where entity_id = p_id);
$$;
revoke execute on function public.entity_cities(bigint) from public, anon, authenticated;

select pg_temp.put_in('public.entity_fields(bigint)', $a$'countries', public.entity_country_codes(e.id),$a$,
  $a$'countries', public.entity_country_codes(e.id), 'cities', public.entity_cities(e.id),$a$);
select pg_temp.put_in('public.admin_save_entity(bigint,jsonb)', $a$select coalesce(jsonb_object_agg(key, value), '{}') into v_changed$a$,
  $a$if p_fields ? 'cities' then p_fields := jsonb_set(p_fields, '{cities}',
    (select coalesce(jsonb_agg(x order by x), '[]') from (select distinct x from jsonb_array_elements_text(p_fields -> 'cities') x) q)); end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v_changed$a$);
select pg_temp.put_in('public.write_entity_fields(bigint,jsonb)', $a$elsif k = 'countries' then$a$, $a$elsif k = 'cities' then
      if exists (select 1 from jsonb_array_elements_text(v) x where not exists (
          select 1 from public.entities c join public.entity_types t on t.id = c.entity_type_id and t.key = 'city' where c.id = x::bigint and c.id <> p_id)) then
        raise exception 'That is not a city we have';
      end if;
      if v <> '[]' and exists (select 1 from public.containment_edges where parent_id = p_id and kind = 'component') then
        raise exception 'The cities of this one follow from its parts';
      end if;
      delete from public.containment_edges ce using public.entities c, public.entity_types t
        where ce.child_id = p_id and ce.kind = 'geographic' and c.id = ce.parent_id and t.id = c.entity_type_id and t.key = 'city' and not v ? c.id::text;
      delete from public.entity_locations el using public.entities c, public.entity_types t
        where el.entity_id = p_id and c.id = el.place_id and t.id = c.entity_type_id and t.key = 'city' and not v ? c.id::text;
      insert into public.containment_edges (child_id, parent_id, kind)
        select p_id, x::bigint, 'geographic' from jsonb_array_elements_text(v) x where not public.entity_cities(p_id) ? x on conflict do nothing;
      perform public.refresh_entities(array[p_id]);
    elsif k = 'countries' then$a$);

-- What the page of a thing needs: its picture, and the names of the cities it is in or was in.
select pg_temp.put_in('public.admin_entity(bigint)', $a$'overrides', e.overrides,$a$, $a$'overrides', e.overrides,
      'photo', (select jsonb_build_object('path', i.storage_path, 'size', i.sizes[cardinality(i.sizes)], 'format', i.format, 'x', i.focus_x, 'y', i.focus_y, 'author', i.author, 'licence', i.licence)
        from public.entity_images i where i.entity_id = e.id and i.kind = 'photo'),
      'cities', (select coalesce(jsonb_object_agg(c.id::text, c.canonical_name), '{}') from public.entities c
        where public.entity_cities(e.id) || coalesce(e.overrides -> 'cities', '[]') ? c.id::text),$a$);
