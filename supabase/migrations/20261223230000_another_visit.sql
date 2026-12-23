-- "Log another visit" is always a visit of its own, also when the one before is a bare tick. Without "another" a save still
-- fills in that bare tick. The rest of my_save_log() is as it was.
create or replace function public.my_save_log(p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid(); v_thing bigint := (p ->> 'entity')::bigint; v_log bigint := (p ->> 'log')::bigint;
  v_status public.log_status := (p ->> 'status')::public.log_status;
  v_on date := (p ->> 'on')::date; v_prec public.date_precision := coalesce(p ->> 'precision', 'unknown')::public.date_precision;
  v_rating smallint := (p ->> 'rating')::smallint; v_note text := nullif(p ->> 'note', '');
  v_seen public.log_visibility := (p ->> 'visibility')::public.log_visibility;
  v_mode public.log_mode := coalesce(p ->> 'mode', 'default')::public.log_mode;
  v_fields jsonb := coalesce(p -> 'fields', '{}'); v_with jsonb := coalesce(p -> 'with', '[]');
  v_another boolean := coalesce((p ->> 'another')::boolean, false); v_once boolean; v_wish bigint; v_before jsonb; v_moved jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || v_thing, 0));
  select coalesce(jsonb_object_agg(f.list_id, f.done), '{}') into v_before from public.my_followed_progress() f;

  if v_log is not null then
    update public.logs set status = v_status, occurred_on = v_on, occurred_precision = v_prec, rating = v_rating, note = v_note,
        visibility = v_seen, mode = v_mode, fields = v_fields, updated_at = now()
      where id = v_log and user_id = me and entity_id = v_thing;
    if not found then return jsonb_build_object('error', 'gone'); end if;
    delete from public.log_companions where log_id = v_log;
  else
    if v_status = 'wishlisted' and exists (select 1 from public.logs where user_id = me and entity_id = v_thing and status = 'logged') then
      return jsonb_build_object('error', 'logged');
    end if;
    select not t.repeatable into v_once from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.id = v_thing;
    select l.id into v_wish from public.logs l where l.user_id = me and l.entity_id = v_thing and l.status = 'wishlisted' limit 1;
    select l.id into v_log from public.logs l
      where v_status = 'logged' and l.user_id = me and l.entity_id = v_thing and l.status = 'logged'
        and (v_once or not v_another and l.occurred_on is null and l.rating is null and coalesce(l.note, '') = '' and l.fields = '{}')
      order by l.created_at, l.id limit 1;
    v_log := coalesce(v_log, v_wish);
    if v_log is not null then
      update public.logs set status = v_status, visibility = v_seen, fields = fields || v_fields, updated_at = now(),
          occurred_on = coalesce(v_on, occurred_on), occurred_precision = case when v_on is null then occurred_precision else v_prec end,
          rating = coalesce(v_rating, rating), note = coalesce(v_note, note), mode = case when v_mode = 'default' then mode else v_mode end
        where id = v_log;
    else
      insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, rating, note, visibility, mode, fields)
        values (me, v_thing, v_status, v_on, v_prec, v_rating, v_note, v_seen, v_mode, v_fields) returning id into v_log;
    end if;
    -- A wish that became a visit is done with.
    if v_status = 'logged' and v_wish <> v_log then delete from public.logs where id = v_wish; end if;
    if v_with <> '[]' then delete from public.log_companions where log_id = v_log; end if;
  end if;
  insert into public.log_companions (log_id, companion_name)
    select v_log, x.name from jsonb_array_elements_text(v_with) with ordinality x(name, nr) order by x.nr;

  select coalesce(jsonb_agg(jsonb_build_object('listId', l.id::text, 'slug', l.slug, 'name', l.name, 'done', f.done, 'total', f.total)
      order by f.done >= f.total desc, l.name), '[]') into v_moved
    from public.my_followed_progress() f join public.lists l on l.id = f.list_id
    where f.done > coalesce((v_before ->> f.list_id::text)::int, 0);
  return jsonb_build_object('id', v_log::text, 'moved', v_moved);
end $$;
