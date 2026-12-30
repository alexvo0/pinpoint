-- Only a list with everything of one kind can have parts (Alex, 30 Dec 2026: "something cannot be part of top 25 attractions in Cape Town").
-- That is a catalogue, a full set that nobody chose (Countries, World Heritage) or the venues of a sport. Never a pick: a top list, a prize, our own hundred climbs.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- The one place that says which lists can have parts.
create function public.can_have_parts(b public.lists) returns boolean
language sql immutable set search_path = '' as $$
  select b.is_official and b.visibility = 'public' and b.derived_from_entity_id is null and b.part_of_id is null and b.city_id is null
    and (b.yours_first or not b.picked or b.takes_hosts)
$$;
revoke all on function public.can_have_parts(public.lists) from public, anon, authenticated;

-- What can be chosen. What a list is part of already stays among it, so its name shows.
select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)',
  'where b.is_official and b.visibility = ''public'' and b.derived_from_entity_id is null and b.part_of_id is null and b.id <> l.id)',
  'where (public.can_have_parts(b) or b.id = l.part_of_id) and b.id <> l.id)');
select pg_temp.put_in('public.admin_draft(bigint)',
  'where b.is_official and b.visibility = ''public'' and b.derived_from_entity_id is null and b.part_of_id is null and b.id is distinct from d.list_id)',
  'where public.can_have_parts(b) and b.id is distinct from d.list_id)');

-- What is saved.
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)',
  'where b.id = (v_changed ->> ''part_of_id'')::bigint and b.id <> p_id and b.is_official and b.part_of_id is null)',
  'where b.id = (v_changed ->> ''part_of_id'')::bigint and b.id <> p_id and public.can_have_parts(b))');
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', 'A list can stand inside one of ours that isn''''t inside another itself',
  'A list can only be part of a catalogue or a full set, such as Countries');
select pg_temp.put_in('public.admin_draft_save(bigint,jsonb)',
  'and b.is_official and b.part_of_id is null and b.id is distinct from d.list_id) then raise exception ''Pick another list''',
  'and public.can_have_parts(b) and b.id is distinct from d.list_id) then raise exception ''A list can only be part of a catalogue or a full set, such as Countries''');

-- What comes with a file, and what going live fills in.
select pg_temp.put_in('public.draft_check(public.list_drafts)', 'and b.is_official and b.part_of_id is null)', 'and public.can_have_parts(b))');
select pg_temp.put_in('public.draft_apply_check(public.list_drafts)', 'and b.is_official and b.part_of_id is null and b.id <> d.list_id', 'and public.can_have_parts(b) and b.id <> d.list_id');
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', 'and b.is_official and b.visibility = ''public'' and b.part_of_id is null)', 'and public.can_have_parts(b))');
