set lock_timeout = '8s';
-- Logging without internet (Alex, 24 Dec 2026). A phone keeps a log until it is sure that it arrived, and sends it again when
-- it isn't. Every log it sends has a key of its own, made on the phone; a key that was here before changes nothing.
create table public.sent_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  key uuid not null,
  -- No foreign key: a log taken off later must not come back when the same key arrives once more.
  log_id bigint,
  made boolean not null default false,
  taken_back boolean not null default false,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);
comment on table public.sent_logs is 'Keys of the logs a device sent, so that sending twice saves once. made: it made a new log (log_id) and did not fill in one that was there. taken_back: removed on the device, maybe before it arrived.';
alter table public.sent_logs enable row level security;
create policy "own sent logs" on public.sent_logs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.sent_logs from anon, authenticated;
grant select, insert, update on public.sent_logs to authenticated;

-- my_tick() (p_log null) or my_save_log(), once per key. "state": saved, again (it was here already), taken_back, or refused
-- with "error". p_at: when it was tapped on the device, so that a log without a date keeps its place in the diary.
create function public.my_send_log(p_key uuid, p_entity bigint, p_log jsonb default null, p_at timestamptz default null) returns jsonb
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid(); was public.sent_logs; had bigint[]; v_log bigint; ans jsonb := '{}';
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_key::text, 0));
  select * into was from public.sent_logs s where s.user_id = me and s.key = p_key;
  if found then return jsonb_build_object('state', case when was.taken_back then 'taken_back' else 'again' end, 'id', was.log_id::text); end if;

  -- The same lock as in my_tick() and my_save_log(), taken before looking at what is there.
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_entity, 0));
  select coalesce(array_agg(l.id), '{}') into had from public.logs l where l.user_id = me and l.entity_id = p_entity;
  if p_log is null then
    perform public.my_tick(p_entity, true);
    select l.id into v_log from public.logs l where l.user_id = me and l.entity_id = p_entity and l.status = 'logged' order by l.id = any (had), l.id limit 1;
  else
    ans := public.my_save_log(p_log || jsonb_build_object('entity', p_entity));
    if ans ? 'error' then return ans || '{"state": "refused"}'; end if;
    v_log := (ans ->> 'id')::bigint;
  end if;
  insert into public.sent_logs (user_id, key, log_id, made) values (me, p_key, v_log, v_log <> all (had));
  if v_log <> all (had) and p_at between now() - interval '1 year' and now() then
    update public.logs set created_at = p_at where id = v_log and user_id = me;
  end if;
  return ans || jsonb_build_object('state', 'saved', 'id', v_log::text);
end $$;
revoke all on function public.my_send_log(uuid, bigint, jsonb, timestamptz) from public, anon;
grant execute on function public.my_send_log(uuid, bigint, jsonb, timestamptz) to authenticated;

-- Takes a log back that was removed on the device while nobody knew whether it had arrived. If it comes in later, it does
-- nothing any more. A log that was changed since, or has photos, stays: "kept".
create function public.my_take_back(p_key uuid) returns text
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid(); was public.sent_logs;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_key::text, 0));
  select * into was from public.sent_logs s where s.user_id = me and s.key = p_key;
  if not found then
    insert into public.sent_logs (user_id, key, taken_back) values (me, p_key, true);
    return 'taken_back';
  end if;
  if was.taken_back then return 'taken_back'; end if;
  if not was.made then return 'kept'; end if;
  delete from public.logs l where l.id = was.log_id and l.user_id = me and l.updated_at <= was.sent_at
    and not exists (select 1 from public.log_photos p where p.log_id = l.id);
  if exists (select 1 from public.logs l where l.id = was.log_id and l.user_id = me) then return 'kept'; end if;
  update public.sent_logs s set taken_back = true where s.user_id = me and s.key = p_key;
  return 'taken_back';
end $$;
revoke all on function public.my_take_back(uuid) from public, anon;
grant execute on function public.my_take_back(uuid) to authenticated;

-- What the phone keeps to log without internet: the things on the lists somebody follows (of a list followed in parts only
-- those parts), the shortest lists first, up to p_max things. "left": lists that didn't fit.
create function public.my_offline_things(p_max int default 3000) returns jsonb
language sql stable set search_path = '' as $$
  with follows as materialized (
    select f.list_id, f.whole, l.name from public.list_follows f join public.lists l on l.id = f.list_id where f.user_id = (select auth.uid())
  ),
  piece as (
    select f.list_id, f.name, null::bigint as part_id, z.members as n from follows f join public.list_sizes z on z.list_id = f.list_id where f.whole
    union all
    select f.list_id, f.name, c.part_id, n.members from follows f
    join public.list_part_choices c on c.list_id = f.list_id and c.user_id = (select auth.uid()) and c.shown
    join public.list_place_counts n on n.list_id = c.list_id and n.place_id = c.part_id
    where not f.whole
  ),
  sized as materialized (select p.*, sum(p.n) over (order by p.n, p.list_id, p.part_id nulls first) as upto from piece p where p.n > 0),
  thing as materialized (
    select lm.entity_id as id from sized s join public.list_members lm on lm.list_id = s.list_id and not lm.excluded
      where s.upto <= p_max and s.part_id is null
    union
    select mp.entity_id from sized s join public.list_member_places mp on mp.list_id = s.list_id and mp.place_id = s.part_id
      where s.upto <= p_max and s.part_id is not null
  ),
  own as materialized (
    select distinct coalesce(m.surviving_id, l.entity_id) as id from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.status = 'logged'
  ),
  reached as materialized (select r.entity_id as id from public.my_reached_entities() r),
  row as (
    select e.id, e.canonical_name, e.entity_type_id as type, e.attributes ->> 'street' as street, e.lat, e.lng,
      case when o.id is not null then 2 when r.id is not null then 1 else 0 end as done
    from thing t join public.entities e on e.id = t.id left join own o on o.id = e.id left join reached r on r.id = e.id
  )
  select jsonb_build_object(
    'things', coalesce((select jsonb_agg(jsonb_build_array(w.id::text, w.canonical_name, y.key, w.done, round(w.lat::numeric, 3), round(w.lng::numeric, 3), w.street) order by w.canonical_name, w.id)
      from row w join public.entity_types y on y.id = w.type), '[]'),
    'types', coalesce((select jsonb_object_agg(y.key, jsonb_build_object('repeatable', y.repeatable,
        'rating', exists (select 1 from public.entity_type_log_fields f where f.entity_type_id = y.id and f.field_key = 'rating')))
      from public.entity_types y where y.id in (select type from row)), '{}'),
    'left', coalesce((select jsonb_agg(distinct s.name) from sized s where s.upto > p_max), '[]'))
$$;
revoke all on function public.my_offline_things(int) from public, anon;
grant execute on function public.my_offline_things(int) to authenticated;
