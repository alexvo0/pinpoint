-- Putting something on a list, or taking it off, changes nothing about what lies inside it (30 Dec 2026: "EU countries" never got past 0).
-- refresh_entities() works out everything below a thing again, 100,000 places for 27 countries, and ran out of time.
-- So its second half stands by itself, and whatever only changes who is on a list calls that.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- The second half, taken over word for word: places, types and counts of these things on every list they are on.
do $$
declare f text := pg_get_functiondef('public.refresh_entities(bigint[])'::regprocedure); v_from int; v_to int; o text := 'perform public.note_types(v_members);';
begin
  v_from := strpos(f, o); v_to := strpos(f, 'end $function$');
  if v_from = 0 or v_to < v_from then raise exception 'refresh_entities has changed'; end if;
  execute 'create function public.refresh_members(v_members bigint[]) returns void language plpgsql security definer set search_path = '''' as $body$
declare v_lists bigint[]; v_places bigint[];
begin
  ' || substr(f, v_from, v_to - v_from) || 'end $body$';
  execute replace(left(f, v_from - 1), 'v_members bigint[]; v_lists bigint[]; v_places bigint[];', 'v_members bigint[];') || 'perform public.refresh_members(v_members);
' || substr(f, v_to);
end $$;
revoke all on function public.refresh_members(bigint[]) from public, anon, authenticated;

-- New things still need all of it; what we had already only comes on the list.
select pg_temp.put_in('public.draft_place(public.list_drafts,integer)', $q$select array_agg(distinct eid) into v_ids from draft_now;
  perform public.refresh_entities(v_ids);$q$, $q$select array_agg(distinct eid) into v_ids from draft_now where fresh;
  if v_ids is not null then perform public.refresh_entities(v_ids); end if;
  select array_agg(distinct eid) into v_ids from draft_now where not fresh;
  if v_ids is not null then perform public.refresh_members(v_ids); end if;$q$);
select pg_temp.put_in('public.draft_take_back(public.list_drafts,integer)', 'refresh_entities(', 'refresh_members(');
select pg_temp.put_in('public.draft_change(public.list_drafts,integer)', 'refresh_entities(array[e.id])', 'refresh_members(array[e.id])');
select pg_temp.put_in('public.fill_bigger(bigint)', 'refresh_entities(', 'refresh_members(');
select pg_temp.put_in('public.make_hosts(bigint,bigint[])', 'refresh_entities(', 'refresh_members(');
-- By hand in the back-end too: a thing made there has had its own already (new_entity()).
select pg_temp.put_in('public.admin_list_add(bigint,jsonb)', 'refresh_entities(', 'refresh_members(');
select pg_temp.put_in('public.admin_list_remove(bigint,bigint)', 'refresh_entities(', 'refresh_members(');
