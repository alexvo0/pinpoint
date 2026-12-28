-- A spreadsheet somebody kept brings along when, how many stars and which lines are done (Alex, 28 Dec 2026). A row that
-- comes in twice changes nothing: the same thing on the same date is one log, and what somebody filled in here stays.

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- Many logs at once: [{entity, on, precision, rating}]. my_save_log() counts the lists around every log, too slow for hundreds.
create function public.my_log_many(p_rows jsonb) returns int
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid(); g record; v_same bigint; v_free bigint; v_any boolean; v_wish bigint; n int := 0;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'At most 2,000 at a time'; end if;
  perform pg_advisory_xact_lock(hashtextextended('many logs' || me::text, 0));
  for g in
    select r.thing, r.day, r.prec, max(r.stars) as stars, not t.repeatable as once
    from (select public.resolve_entity((x ->> 'entity')::bigint) as thing, (x ->> 'on')::date as day, (x ->> 'rating')::smallint as stars,
        case when x ->> 'on' is null then 'unknown' else coalesce(x ->> 'precision', 'day') end::public.date_precision as prec
      from jsonb_array_elements(p_rows) x) r
    join public.entities e on e.id = r.thing and (e.status in ('active', 'unchecked') or e.status = 'draft' and e.created_by = me)
    join public.entity_types t on t.id = e.entity_type_id
    group by r.thing, r.day, r.prec, t.repeatable
    -- What happens once keeps the last date; a line without a date comes after those with one, which already say it.
    order by r.thing, r.day desc nulls last
  loop
    v_same := null; v_free := null; v_any := false; v_wish := null;
    select min(l.id) filter (where l.status = 'logged' and l.occurred_on is not distinct from g.day and l.occurred_precision = g.prec),
        min(l.id) filter (where l.status = 'logged' and (g.once or l.occurred_on is null and (l.rating is null or l.rating = g.stars) and coalesce(l.note, '') = '' and l.fields - 'saw' = '{}')),
        coalesce(bool_or(l.status = 'logged'), false), min(l.id) filter (where l.status = 'wishlisted')
      into v_same, v_free, v_any, v_wish from public.logs l where l.user_id = me and l.entity_id = g.thing;
    if v_same is not null or v_any and g.day is null then
      update public.logs set rating = g.stars, updated_at = now() where g.stars is not null and rating is null
        and id = coalesce(v_same, (select l.id from public.logs l where l.user_id = me and l.entity_id = g.thing and l.status = 'logged' order by l.occurred_on desc nulls last, l.id desc limit 1));
    elsif coalesce(v_free, v_wish) is not null then
      update public.logs set status = 'logged', rating = coalesce(rating, g.stars), updated_at = now(),
          occurred_precision = case when occurred_on is null then g.prec else occurred_precision end, occurred_on = coalesce(occurred_on, g.day)
        where id = coalesce(v_free, v_wish);
      n := n + 1;
    else
      insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, rating) values (me, g.thing, 'logged', g.day, g.prec, g.stars);
      n := n + 1;
    end if;
    delete from public.logs where user_id = me and entity_id = g.thing and status = 'wishlisted';
  end loop;
  return n;
end $$;

/* A log that only says when and how many stars, so it can go along with many others. */
create function public.is_plain_log(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p ->> 'status', 'logged') = 'logged' and coalesce(p ->> 'visibility', 'friends') = 'friends' and coalesce(p ->> 'mode', 'default') = 'default'
    and p ->> 'note' is null and p ->> 'price' is null and coalesce(p -> 'fields', '{}') = '{}' and coalesce(p -> 'with', '[]') = '[]'
$$;

-- Lines of a spreadsheet on a list that is there, with their logs. Stars are asked on the list from then on, when it is yours.
create function public.my_bring_in(p_list bigint, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lists; v_put jsonb; v_rows jsonb; v_items jsonb;
begin
  l := public.addable_list(p_list);
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Nothing to bring in'; end if;
  -- The same file again, or a newer one: a name that stands on the list is that thing, not another one.
  with here as (
    select public.f_unaccent(e.canonical_name) as name, min(e.id) as id, min(e.lat) as lat, min(e.lng) as lng
    from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = p_list and not m.excluded group by 1 having count(*) = 1
  )
  select coalesce(jsonb_agg(case when h.id is null then i.item else jsonb_strip_nulls(jsonb_build_object('id', h.id::text, 'note', i.item -> 'note', 'logs', i.item -> 'logs')) end order by i.nr), '[]') into v_items
    from jsonb_array_elements(p_items) with ordinality i(item, nr)
    left join here h on i.item ->> 'id' is null and h.name = public.f_unaccent(trim(i.item ->> 'name'))
      and (i.item ->> 'lat' is null or h.lat is null or abs(h.lat - (i.item ->> 'lat')::float8) < 0.002 and abs(h.lng - (i.item ->> 'lng')::float8) < 0.002);
  v_put := public.my_list_put(p_list, v_items);
  select jsonb_agg(j.log || jsonb_build_object('entity', v_put -> 'ids' ->> (i.nr::int - 1))) into v_rows
    from jsonb_array_elements(p_items) with ordinality i(item, nr), jsonb_array_elements(case when jsonb_typeof(i.item -> 'logs') = 'array' then i.item -> 'logs' else '[]' end) j(log)
    where public.is_plain_log(j.log);
  if v_rows is not null then perform public.my_log_many(v_rows); end if;
  if l.owner_id = auth.uid() and v_rows @? '$[*] ? (@.rating != null)' and not exists (select 1 from public.list_log_fields where list_id = p_list and field_key = 'rating') then
    insert into public.list_log_fields (list_id, field_key, position, placement) values (p_list, 'rating', 22, 'first');
  end if;
  return v_put;
end $$;

-- A new list takes them along in the same way; only what holds more is saved one by one.
select pg_temp.put_in('public.my_new_list(text,text,jsonb,boolean,jsonb,jsonb,boolean)', 'then i -> ''logs'' else ''[]'' end)) > 200', 'then i -> ''logs'' else ''[]'' end) one where not public.is_plain_log(one)) > 200');
select pg_temp.put_in('public.my_new_list(text,text,jsonb,boolean,jsonb,jsonb,boolean)', 'with ordinality j(log, o) order by i.nr, j.o loop', 'with ordinality j(log, o) where not public.is_plain_log(j.log) order by i.nr, j.o loop');
select pg_temp.put_in('public.my_new_list(text,text,jsonb,boolean,jsonb,jsonb,boolean)', '  for g in select v_put.ids[i.nr] as thing, j.log', '  perform public.my_log_many((select coalesce(jsonb_agg(j.log || jsonb_build_object(''entity'', v_put.ids[i.nr])), ''[]'') from jsonb_array_elements(p_items) with ordinality i(item, nr),
      jsonb_array_elements(case when jsonb_typeof(i.item -> ''logs'') = ''array'' then i.item -> ''logs'' else ''[]'' end) j(log) where public.is_plain_log(j.log)));
  for g in select v_put.ids[i.nr] as thing, j.log');

-- The address that came along finds the spot afterwards.
select pg_temp.put_in('public.my_unplaced(bigint)', 'select e.id, e.canonical_name, m.rank', 'select e.id, e.canonical_name, e.attributes ->> ''address'' as address, m.rank');
select pg_temp.put_in('public.my_unplaced(bigint)', '''name'', x.canonical_name)', '''name'', x.canonical_name, ''address'', x.address)');

-- On the health page: who ticked what belongs to the page of a list.
select pg_temp.put_in('public.health_area(text)', '''my_moments'')', '''my_moments'', ''my_together'')');

revoke all on function public.my_log_many(jsonb), public.is_plain_log(jsonb), public.my_bring_in(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.my_log_many(jsonb), public.my_bring_in(bigint, jsonb) to authenticated;
