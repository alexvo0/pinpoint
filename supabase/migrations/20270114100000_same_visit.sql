-- A file with a full day beside a log with only its year (12 May 2013 and 2013) is one visit, not two. And a name somebody
-- typed on a list of their own before counts on ours too, instead of beside it (Alex, 29 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── One visit ────────────────────────────────────────────────────────────────────────────────
-- One of the two says only the year or the month, and the other falls in it.
create function public.same_period(a date, a_prec public.date_precision, b date, b_prec public.date_precision) returns boolean
language sql immutable set search_path = '' as $$
  select a is not null and b is not null and a_prec <> b_prec and case
    when 'year' in (a_prec, b_prec) then date_trunc('year', a) = date_trunc('year', b)
    when 'month' in (a_prec, b_prec) then date_trunc('month', a) = date_trunc('month', b)
    else false end
$$;
revoke all on function public.same_period(date, public.date_precision, date, public.date_precision) from public, anon;
grant execute on function public.same_period(date, public.date_precision, date, public.date_precision) to authenticated;

-- Two visits in one year stay two: each log is one line of the file at most, one that another line fits exactly is that line's,
-- and two different theatres are two visits.
select pg_temp.put_in('public.my_log_many(jsonb)', 'v_log bigint; n int := 0;', 'v_log bigint; v_near bigint; v_used bigint[] := ''{}''; n int := 0;');
select pg_temp.put_in('public.my_log_many(jsonb)', 'v_wish := null; v_log := null;', 'v_wish := null; v_log := null; v_near := null;');
select pg_temp.put_in('public.my_log_many(jsonb)', '    if v_same is not null then
', '    if v_same is null and g.day is not null and not g.once then
      select l.id into v_near from public.logs l
        where l.user_id = me and l.entity_id = g.thing and l.status = ''logged'' and l.id <> all (v_used) and public.same_period(l.occurred_on, l.occurred_precision, g.day, g.prec)
          and coalesce(public.f_unaccent(l.fields -> ''venue'' ->> ''name'') = public.f_unaccent(g.said -> ''venue'' ->> ''name''), true)
          and not exists (select 1 from jsonb_array_elements(p_rows) x where public.resolve_entity((x ->> ''entity'')::bigint) = g.thing and (x ->> ''on'')::date = l.occurred_on
            and coalesce(x ->> ''precision'', ''day'') = l.occurred_precision::text)
        order by l.occurred_precision = ''month'' desc, l.id limit 1;
    end if;
    if v_near is not null then
      -- The date that says most stays, and only what is empty is filled in.
      v_log := v_near;
      update public.logs l set rating = coalesce(l.rating, g.stars), fields = g.said || l.fields, updated_at = now(),
          occurred_on = case when l.occurred_precision = ''year'' or g.prec = ''day'' then g.day else l.occurred_on end,
          occurred_precision = case when l.occurred_precision = ''year'' or g.prec = ''day'' then g.prec else l.occurred_precision end
        where l.id = v_log and (g.prec = ''day'' or l.occurred_precision = ''year'' or l.rating is null and g.stars is not null or g.said || l.fields <> l.fields);
    elsif v_same is not null then
');
select pg_temp.put_in('public.my_log_many(jsonb)', '    if v_log is not null and g.people', '    v_used := v_used || v_log;
    if v_log is not null and g.people');

-- ── Typed before ─────────────────────────────────────────────────────────────────────────────
-- What of theirs an import put on our list, which stood on a list of their own already.
alter table public.imports add column put bigint[] not null default '{}';

select pg_temp.put_in('public.my_import(uuid,bigint,jsonb,text,bigint[])', 'v_list bigint; v_room int;', 'v_list bigint; v_room int; v_put bigint[] := ''{}''; v_mine bigint; v_name text; v_own jsonb;');
select pg_temp.put_in('public.my_import(uuid,bigint,jsonb,text,bigint[])', '  for i in select x.item, x.nr', '  -- What they typed themselves of these kinds, by name.
  if not v_place then
    select jsonb_object_agg(q.n, q.ids) into v_own from (select public.f_unaccent(e.canonical_name) as n, jsonb_agg(e.id) as ids from public.entities e
        join public.entity_types k on k.id = e.entity_type_id join public.entity_types o on o.id = v_type
        where e.created_by = me and e.status in (''draft'', ''unchecked'') and k.primitive = o.primitive and coalesce(k.shown_under_id, k.id) = coalesce(o.shown_under_id, o.id) group by 1) q;
  end if;
  for i in select x.item, x.nr');
select pg_temp.put_in('public.my_import(uuid,bigint,jsonb,text,bigint[])', 'e.status = ''draft'' and e.created_by = me);
    else', 'e.status = ''draft'' and e.created_by = me);
      v_name := public.f_unaccent(trim(i.item ->> ''name''));
      if exists (select 1 from public.entities e where e.id = v_id and e.created_by = me and e.status in (''draft'', ''unchecked'')) then
        -- Typed on a list of their own before: from now on it counts here, and waits like any new name.
        if public.takes_new(l.id) and exists (select 1 from public.entities e join public.entity_types k on k.id = e.entity_type_id join public.entity_types o on o.id = v_type
              where e.id = v_id and k.primitive = o.primitive and coalesce(k.shown_under_id, k.id) = coalesce(o.shown_under_id, o.id))
            and not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = v_id and not m.excluded) then
          v_new := v_new || v_id; v_put := v_put || v_id;
        end if;
      elsif not v_place then
        -- Ours now, while they typed it themselves before: that becomes ours, with its logs, or the same evening is there twice.
        for v_mine in select distinct x::bigint from (select v_name as n union select public.f_unaccent(o.canonical_name) from public.entities o where o.id = v_id) k,
            jsonb_array_elements_text(coalesce(v_own -> k.n, ''[]'')) x where x::bigint <> v_id loop
          if public.is_my_thing(v_mine) and exists (select 1 from public.entities e where e.id = v_mine and e.status <> ''merged'') then
            for v_list in select distinct u from unnest(public.own_becomes(v_mine, v_id)) u loop perform public.refresh_list(v_list); end loop;
          end if;
        end loop;
      end if;
    else');
select pg_temp.put_in('public.my_import(uuid,bigint,jsonb,text,bigint[])', 'made = p.made || v_made, done_at', 'made = p.made || v_made, put = p.put || v_put, done_at');
select pg_temp.put_in('public.my_undo_import(uuid)', '  perform public.drop_unused(to_jsonb(p.made));', '  with gone as (delete from public.list_waiting w where w.user_id = me and w.list_id = p.list_id and w.entity_id = any (p.put) returning w.entity_id)
  delete from public.list_members m using gone where m.list_id = p.list_id and m.entity_id = gone.entity_id
    and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id and w.user_id <> me);
  perform public.drop_unused(to_jsonb(p.made));');
