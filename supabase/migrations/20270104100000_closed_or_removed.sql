-- One of two that look like doubles may simply not belong here (Alex, 28 Dec 2026: TeamSport Camberley). Merging is wrong
-- then: it would move the logs of one place to another. So besides merging and keeping both, a thing can be marked as
-- closed (it was real, stays on its lists) or removed (it never was, or doesn't belong): status `retired`, off our lists
-- and out of every search. Nothing is deleted: a log stays in the diary of who made it, people's own lists keep it, an
-- import finds it by its source and key and leaves it alone, and undoing the edit puts it back.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- A removed thing never comes back on a list of ours by itself, whatever a load or a new list brings.
create or replace function public.copy_to_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_status public.entity_status;
begin
  select e.sort_key, e.year_num, e.lat, e.lng, e.status into new.sort_key, new.year_num, new.lat, new.lng, v_status from public.entities e where e.id = new.entity_id;
  if v_status = 'retired' and not new.excluded then
    new.excluded := exists (select 1 from public.lists l where l.id = new.list_id and l.owner_id is null and l.left_at is null);
  end if;
  return new;
end $$;
drop trigger list_members_copy on public.list_members;
create trigger list_members_copy before insert or update of entity_id, excluded on public.list_members for each row execute function public.copy_to_member();

-- Whoever calls this refreshes the thing afterwards, once for all of them.
create function public.remove_thing(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e public.entities; v_lists jsonb; v_edit bigint;
begin
  select * into e from public.entities where id = p_id for update;
  if e.id is null or e.status = 'draft' then raise exception 'That thing does not exist'; end if;
  if e.status in ('merged', 'retired') then raise exception '% is gone already', e.canonical_name; end if;
  if (select t.key = any (public.fixed_categories()) from public.entity_types t where t.id = e.entity_type_id) then
    raise exception 'Countries, continents and World Heritage Sites can not be removed';
  end if;
  if exists (select 1 from public.containment_edges where parent_id = p_id) or exists (select 1 from public.entity_locations where place_id = p_id) then
    raise exception '% has other things inside it', e.canonical_name;
  end if;
  update public.entities set status = 'retired', updated_at = now() where id = p_id;
  with off as (
    update public.list_members m set excluded = true from public.lists l
      where m.entity_id = p_id and not m.excluded and l.id = m.list_id and l.owner_id is null and l.left_at is null returning m.list_id)
  select coalesce(jsonb_agg(list_id), '[]') into v_lists from off;
  v_edit := public.note_edit('remove_thing', p_id, null, e.canonical_name, null, jsonb_build_object('status', e.status, 'lists', v_lists));
  -- That answers whether it is on here twice, too.
  update public.double_pairs p set state = 'kept', edit_id = v_edit
    where p.state = 'open' and p.id in (select id from public.double_pairs where a_id = p_id union select id from public.double_pairs where b_id = p_id);
  update public.suggestions s set status = 'accepted', decided_by = auth.uid(), decided_at = now(), edit_id = v_edit
    where s.status = 'open' and s.kind = 'double' and (s.entity_id = p_id or s.pair_id in (select id from public.double_pairs where edit_id = v_edit));
  return v_edit;
end $$;

create function public.admin_remove_thing(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_edit bigint;
begin
  perform public.require_admin();
  v_edit := public.remove_thing(p_id);
  perform public.refresh_entities(array[p_id]);
  return v_edit;
end $$;

select pg_temp.put_in('public.admin_undo(bigint)', $a$elsif h.action = 'keep_both' then$a$, $a$elsif h.action = 'remove_thing' then
    update public.entities set status = (b ->> 'status')::public.entity_status where id = h.entity_id and status = 'retired';
    if not found then raise exception 'This one is not removed any more'; end if;
    update public.list_members set excluded = false where entity_id = h.entity_id and b -> 'lists' @> to_jsonb(list_id);
    perform public.refresh_entities(array[h.entity_id]);
  elsif h.action = 'keep_both' then$a$);

-- In the table of doubles: `closed` and `remove` name things of the case, before what is left is merged or kept apart.
select pg_temp.put_in('public.admin_settle_doubles(jsonb)', $a$      if v_into is not null then
$a$, $a$      for v_from in select x::bigint from jsonb_array_elements_text(coalesce(c.v -> 'closed', '[]')) x loop
        v_edit := public.admin_save_entity(v_from, '{"a.closed": "yes"}');
        if v_edit is not null then v_mine := v_mine || v_edit; end if;
      end loop;
      for v_from in select x::bigint from jsonb_array_elements_text(coalesce(c.v -> 'remove', '[]')) x loop
        v_edit := public.remove_thing(v_from);
        update public.suggestions set reply = v_reply where edit_id = v_edit;
        v_mine := v_mine || v_edit;
        v_ids := v_ids || v_from;
      end loop;
      if v_into is not null then
$a$);
select pg_temp.put_in('public.admin_settle_doubles(jsonb)', $a$if v_mine = '{}' then raise exception 'Tick at least two$a$,
  $a$if jsonb_array_length(c.v -> 'from') = 0 then raise exception 'Tick at least two$a$);
select pg_temp.put_in('public.merge_into(bigint,bigint)', $a$if a.status = 'merged' or b.status = 'merged' then raise exception 'One of these was merged already'$a$,
  $a$if a.status = 'retired' or b.status = 'retired' then raise exception 'One of these was removed already'; end if;
  if a.status = 'merged' or b.status = 'merged' then raise exception 'One of these was merged already'$a$);

-- The back-end doesn't offer a removed thing for a merge or a list. Its own page and the history still have it.
select pg_temp.put_in('public.admin_find(text,text)', $a$e.status <> 'merged'$a$, $a$e.status not in ('merged', 'retired')$a$);
select pg_temp.put_in('public.admin_match(text[],text)', $a$e.status <> 'merged'$a$, $a$e.status not in ('merged', 'retired')$a$);
select pg_temp.put_in('public.admin_doubles(bigint)', $a$d.status <> 'merged'$a$, $a$d.status not in ('merged', 'retired')$a$);
select pg_temp.put_in('public.admin_doubles_queue(integer)', $a$e.status <> 'merged'$a$, $a$e.status not in ('merged', 'retired')$a$);
select pg_temp.put_in('public.admin_categories()', $a$status <> 'merged'$a$, $a$status not in ('merged', 'retired')$a$);
-- With the edit that removed it, to put it back.
select pg_temp.put_in('public.admin_entity(bigint)', $a$'overrides', e.overrides,$a$, $a$'overrides', e.overrides,
      'removed_by', (select h.id::text from public.catalogue_edits h where e.status = 'retired' and h.entity_id = e.id and h.action = 'remove_thing' and h.undone_at is null order by h.id desc limit 1),
      'inside', exists (select 1 from public.containment_edges where parent_id = e.id) or exists (select 1 from public.entity_locations where place_id = e.id),$a$);

revoke execute on function public.remove_thing(bigint), public.admin_remove_thing(bigint) from public, anon, authenticated;
grant execute on function public.admin_remove_thing(bigint) to authenticated;
