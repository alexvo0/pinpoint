-- Merging a place that has other things inside it, for scripts/import/right-cities.mts: a county, district or ancient city
-- that stood in as a city goes into the city people mean (Alex, 30 December 2026: "Yes, one big city"). This only makes the
-- functions; the work itself goes in small steps, by hand in a quiet hour, because as a migration it took over five minutes.
--
-- What was inside is written down with the merge (catalogue_edits), so undoing it in the back-end gives that back too.
create function public.give_back_inside(p_from bigint, p_into bigint, p_inside jsonb) returns void
language sql security definer set search_path = '' as $$
  delete from public.containment_edges e using jsonb_array_elements(p_inside -> 'edges') x
    where (x ->> 'new')::boolean and e.child_id = (x ->> 'id')::bigint and e.parent_id = p_into and e.kind = (x ->> 'kind')::public.containment_kind;
  insert into public.containment_edges (child_id, parent_id, kind)
    select (x ->> 'id')::bigint, p_from, (x ->> 'kind')::public.containment_kind from jsonb_array_elements(p_inside -> 'edges') x
    where exists (select 1 from public.entities where id = (x ->> 'id')::bigint) on conflict do nothing;
  delete from public.entity_locations l using jsonb_array_elements(p_inside -> 'spots') x
    where (x ->> 'new')::boolean and l.entity_id = (x ->> 'id')::bigint and l.place_id = p_into;
  insert into public.entity_locations (entity_id, place_id) select (x ->> 'id')::bigint, p_from from jsonb_array_elements(p_inside -> 'spots') x
    where exists (select 1 from public.entities where id = (x ->> 'id')::bigint) on conflict do nothing;
$$;
revoke execute on function public.give_back_inside(bigint, bigint, jsonb) from public, anon, authenticated;
do $$
declare d text := pg_get_functiondef('public.admin_undo(bigint)'::regprocedure); a text := 'perform public.undo_merge_rest(v_from, h.entity_id, b);';
begin
  if strpos(d, a) = 0 then raise exception 'admin_undo has changed, look at this step again'; end if;
  execute replace(d, a, a || '
    if b ? ''inside'' then perform public.give_back_inside(v_from, h.entity_id, b -> ''inside''); end if;');
end $$;

-- Several places into one, with what is in them. Gives back what has to be worked out again (refresh_entities), which the
-- caller does once, because that counts whole countries. Leaves out what was merged before, also when it was undone since.
create function public.merge_places(p_from bigint[], p_into bigint) returns bigint[]
language plpgsql security definer set search_path = '' as $$
declare v_from bigint; v_edit bigint; v_inside jsonb; v_moved bigint[]; v_all bigint[] := '{}';
begin
  foreach v_from in array p_from loop
    continue when v_from = p_into or exists (select 1 from public.entity_merges where merged_id = v_from);
    -- The catalogue Cities gives the best known ones a rank.
    update public.list_members m set rank = o.rank from public.list_members o
      where m.entity_id = p_into and o.entity_id = v_from and o.list_id = m.list_id and m.rank is null and o.rank is not null;
    select array_agg(distinct x.id) into v_moved from (
      select child_id as id from public.containment_edges where parent_id = v_from
      union all select entity_id from public.entity_locations where place_id = v_from) x;
    v_inside := jsonb_build_object(
      'edges', (select coalesce(jsonb_agg(jsonb_build_object('id', e.child_id, 'kind', e.kind, 'new', not exists (select 1 from public.containment_edges o
        where o.child_id = e.child_id and o.parent_id = p_into and o.kind = e.kind))), '[]') from public.containment_edges e where e.parent_id = v_from),
      'spots', (select coalesce(jsonb_agg(jsonb_build_object('id', l.entity_id, 'new', not exists (select 1 from public.entity_locations o
        where o.entity_id = l.entity_id and o.place_id = p_into))), '[]') from public.entity_locations l where l.place_id = v_from));
    insert into public.containment_edges (child_id, parent_id, kind)
      select child_id, p_into, kind from public.containment_edges where parent_id = v_from and child_id <> p_into on conflict do nothing;
    delete from public.containment_edges where parent_id = v_from;
    insert into public.entity_locations (entity_id, place_id)
      select entity_id, p_into from public.entity_locations where place_id = v_from on conflict do nothing;
    delete from public.entity_locations where place_id = v_from;
    v_edit := public.merge_into(v_from, p_into);
    update public.catalogue_edits set before = before || jsonb_build_object('inside', v_inside) where id = v_edit;
    v_all := v_all || v_moved || v_from;
  end loop;
  return v_all;
end $$;
revoke execute on function public.merge_places(bigint[], bigint) from public, anon, authenticated;
