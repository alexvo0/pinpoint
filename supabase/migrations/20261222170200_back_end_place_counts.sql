-- refresh_entities() also keeps list_place_counts right, which refresh_list_member_places() fills in full.
create or replace function public.refresh_entities(p_ids bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[]; v_members bigint[]; v_lists bigint[]; v_places bigint[];
begin
  select array_agg(distinct x) into v_all from (
    select unnest(p_ids) as x
    union select descendant_id from public.containment_closure where ancestor_id = any(p_ids)
  ) s;
  delete from public.containment_closure where descendant_id = any(v_all);
  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth)
  with recursive walk(anc, des, kind, depth) as (
    select parent_id, child_id, kind, 1 from public.containment_edges where child_id = any(v_all)
    union all
    select e.parent_id, w.des, w.kind, w.depth + 1
    from walk w join public.containment_edges e on e.child_id = w.anc and e.kind = w.kind
    where w.depth < 20
  )
  select anc, des, kind, min(depth) from walk group by anc, des, kind
  union all
  select id, id, 'geographic'::public.containment_kind, 0 from public.entities where id = any(v_all);

  -- A property's places come from its parts too.
  select array_agg(distinct x) into v_members from (
    select unnest(v_all) as x
    union select ancestor_id from public.containment_closure where descendant_id = any(v_all) and kind = 'component'
  ) s;
  with gone as (delete from public.list_member_places where entity_id = any(v_members) returning list_id, place_id)
  select array_agg(distinct list_id), array_agg(distinct place_id) into v_lists, v_places from gone;
  insert into public.list_member_places (list_id, entity_id, place_id)
  with m as (select list_id, entity_id from public.list_members where not excluded and entity_id = any(v_members))
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0;

  -- The number on each part of a list, for the lists and places that were or are now involved.
  select array_agg(distinct list_id), array_agg(distinct place_id) into v_lists, v_places from (
    select unnest(v_lists) as list_id, null::bigint as place_id union all select null, unnest(v_places)
    union all select list_id, place_id from public.list_member_places where entity_id = any(v_members)
  ) s;
  delete from public.list_place_counts where list_id = any(v_lists) and place_id = any(v_places);
  insert into public.list_place_counts (list_id, place_id, members)
    select list_id, place_id, count(*)::int from public.list_member_places
    where list_id = any(v_lists) and place_id = any(v_places) group by 1, 2;
end $$;
