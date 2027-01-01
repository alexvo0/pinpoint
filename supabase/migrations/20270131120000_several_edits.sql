-- Several details of one thing suggested in one go (Alex, 31 Dec 2026: "Gotta do one-by-one which is annoying"). Each stays a row of its
-- own; `set_id`, the number of the first, says which were sent together. They are answered together too, and one set is one for the day.
set local lock_timeout = '8s';
alter table public.suggestions add column set_id bigint;
create index suggestions_set_idx on public.suggestions (set_id) where set_id is not null;

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.put_in('public.suggest(text,bigint,bigint,text,text,text)', 'select count(*) from public.suggestions', 'select count(distinct coalesce(set_id, id)) from public.suggestions');
select pg_temp.put_in('public.my_thing_details(bigint,jsonb)', 'select count(*) from public.suggestions', 'select count(distinct coalesce(g.set_id, g.id)) from public.suggestions');

/** Details of one thing, sent together: [{kind, field, value}], each detail once. The note goes for all of them. */
create function public.suggest_many(p_entity bigint, p_edits jsonb, p_note text) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_first bigint; v_n int;
begin
  if jsonb_typeof(p_edits) is distinct from 'array' then raise exception 'That did not work'; end if;
  v_n := jsonb_array_length(p_edits);
  if p_entity is null or v_n not between 1 and 30 or exists (select 1 from jsonb_array_elements(p_edits) x
      where x ->> 'kind' is null or x ->> 'kind' not in ('name', 'place', 'fact') or (x ->> 'kind' = 'fact') <> (x ->> 'field' is not null) or length(trim(coalesce(x ->> 'value', ''))) not between 1 and 500)
    or (select count(distinct (x ->> 'kind') || coalesce(x ->> 'field', '')) from jsonb_array_elements(p_edits) x) < v_n then raise exception 'That is too short or too long'; end if;
  -- The first one goes the usual way, with all that is checked there.
  v_first := public.suggest(p_edits -> 0 ->> 'kind', p_entity, null, p_edits -> 0 ->> 'value', p_note, p_edits -> 0 ->> 'field');
  if v_n > 1 then
    update public.suggestions set set_id = v_first where id = v_first;
    insert into public.suggestions (user_id, entity_id, kind, value, note, field, set_id)
      select auth.uid(), p_entity, x ->> 'kind', trim(x ->> 'value'), nullif(trim(p_note), ''), x ->> 'field', v_first
      from jsonb_array_elements(p_edits) with ordinality q(x, o) where o > 1 order by o;
  end if;
  return v_first;
end $$;
revoke all on function public.suggest_many(bigint, jsonb, text) from public, anon;
grant execute on function public.suggest_many(bigint, jsonb, text) to authenticated;

-- The back-end gets a set whole, as one of what waits.
select pg_temp.put_in('public.admin_queue()', $q$'id', s.id::text, 'kind', s.kind,$q$, $q$'id', s.id::text, 'set', s.set_id::text, 'kind', s.kind,$q$);
select pg_temp.put_in('public.admin_queue()', $q$jsonb_agg(x order by x ->> 'at')$q$, $q$jsonb_agg(x order by x ->> 'at', (x ->> 'id')::bigint)$q$);
select pg_temp.put_in('public.admin_queue()', $q$row_number() over (partition by o.entity_id is null, o.kind, case when o.field like 'a.%' then null else o.field end order by o.created_at, o.id)$q$,
  $q$dense_rank() over (partition by o.entity_id is null, o.set_id is null, case when o.set_id is null then o.kind end, case when o.set_id is null and o.field not like 'a.%' then o.field end order by coalesce(o.set_id, o.id))$q$);
select pg_temp.put_in('public.admin_queue()', $q$entity_id is not null as thing, kind, case when field like 'a.%' then null else field end as field, count(*) as n$q$,
  $q$entity_id is not null as thing, case when set_id is null then kind else 'set' end as kind, case when set_id is null and field not like 'a.%' then field end as field, count(distinct coalesce(set_id, id)) as n$q$);

/** Answers a whole set: those in p_accept are used, the others are not. p_fields has all that changes, so it is one edit with one undo. */
create function public.admin_decide_set(p_set bigint, p_accept bigint[], p_fields jsonb, p_reply text) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_entity bigint;
begin
  perform public.require_admin();
  select entity_id into v_entity from public.suggestions where set_id = p_set and status = 'open' order by id limit 1;
  if v_entity is null then raise exception 'Someone decided on this one already'; end if;
  update public.suggestions set status = case when id = any (coalesce(p_accept, '{}')) then 'accepted' else 'declined' end, reply = nullif(trim(p_reply), ''),
    decided_by = auth.uid(), decided_at = now() where set_id = p_set and status = 'open';
  if coalesce(cardinality(p_accept), 0) = 0 or coalesce(p_fields, '{}') = '{}' then return null; end if;
  return public.admin_save_entity(v_entity, p_fields);
end $$;
revoke all on function public.admin_decide_set(bigint, bigint[], jsonb, text) from public, anon;
grant execute on function public.admin_decide_set(bigint, bigint[], jsonb, text) to authenticated;

create or replace function public.admin_reopen(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  update public.suggestions set status = 'open', reply = null, decided_by = null, decided_at = null
    where id = p_id or set_id = (select s.set_id from public.suggestions s where s.id = p_id);
end $$;
