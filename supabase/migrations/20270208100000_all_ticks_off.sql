-- "Remove all my ticks" on a list (Alex, 2 Jan 2027), for when an import went wrong. What goes is kept for thirty days, photos
-- included, so "Bring back" on that list can undo it.
set lock_timeout = '8s';

create table public.removed_ticks (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Stays without its list: the nightly copy still has to take the files away.
  list_id bigint references public.lists (id) on delete set null,
  things int not null,
  saved jsonb not null,
  removed_at timestamptz not null default now()
);
create index removed_ticks_user_idx on public.removed_ticks (user_id, list_id);
create index removed_ticks_list_idx on public.removed_ticks (list_id);
alter table public.removed_ticks enable row level security;
revoke all on public.removed_ticks from public, anon, authenticated;

-- The row rule of lists: the functions here don't go through it.
create function public.sees_list(p_list bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lists l where l.id = p_list
    and (l.visibility <> 'private' or l.owner_id = (select auth.uid()) or l.left_at is not null and public.i_follow(l.id) or l.owner_id is not null and l.taken_down_at is null and public.i_joined(l.id)))
$$;

-- Your own logs that tick something on a list, or on a part of it. Not what is ticked through another log, and on a list of venues
-- only visits for that: `strip` is then what goes off a visit for something else as well. None on a list where a way is tracked.
create function public.my_logs_on(p_list bigint, p_part bigint, p_fact text) returns table (log_id bigint, thing bigint, strip text)
language sql stable security definer rows 200 set search_path = '' as $$
  select l.id, x.thing, case when jsonb_array_length(s.saw) > 1 then v.category end
  from public.logs l
  cross join lateral (select public.resolve_entity(l.entity_id) as thing offset 0) x
  cross join lateral (select case when jsonb_typeof(l.fields -> 'saw') = 'array' then l.fields -> 'saw' else '[]' end as saw) s
  left join (select y.category from public.venue_lists() y where y.list_id = p_list limit 1) v on true
  where l.user_id = (select auth.uid()) and l.status = 'logged' and (select public.sees_list(p_list)) and (select public.my_way(p_list)) is null
    and (v.category is null or s.saw = '[]' or s.saw ? v.category)
    and exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = x.thing and not m.excluded offset 0)
    and (p_list, x.thing) not in (select w.list_id, w.entity_id from public.waiting_for_others() w)
    and not exists (select 1 from public.list_tick_exceptions e where e.user_id = l.user_id and e.list_id = p_list and e.entity_id = x.thing)
    and (p_part is null or exists (select 1 from public.list_member_places c where c.list_id = p_list and c.place_id = p_part and c.entity_id = x.thing offset 0))
    and (p_fact is null or exists (select 1 from public.entities e where e.id = x.thing and public.fact_matches(e.attributes, p_fact) offset 0))
$$;
-- The same on a list where you track what you spotted or drove.
create function public.my_ways_on(p_list bigint, p_part bigint, p_fact text) returns table (entity_id bigint, thing bigint, way text, created_at timestamptz)
language sql stable security definer rows 200 set search_path = '' as $$
  select t.entity_id, x.thing, t.way, t.created_at from public.way_ticks t
  cross join lateral (select public.resolve_entity(t.entity_id) as thing offset 0) x
  where t.user_id = (select auth.uid()) and t.way = (select public.my_way(p_list)) and (select public.sees_list(p_list))
    and exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = x.thing and not m.excluded offset 0)
    and not exists (select 1 from public.list_tick_exceptions e where e.user_id = t.user_id and e.list_id = p_list and e.entity_id = x.thing)
    and (p_part is null or exists (select 1 from public.list_member_places c where c.list_id = p_list and c.place_id = p_part and c.entity_id = x.thing offset 0))
    and (p_fact is null or exists (select 1 from public.entities e where e.id = x.thing and public.fact_matches(e.attributes, p_fact) offset 0))
$$;
-- The visit that came with driving on a track, as long as nothing was added to it: my_tick_way() takes that one along too.
create function public.my_visits_with(p_list bigint, p_part bigint, p_fact text) returns table (log_id bigint)
language sql stable security definer rows 50 set search_path = '' as $$
  select l.id from public.my_ways_on(p_list, p_part, p_fact) w join public.logs l on l.user_id = (select auth.uid()) and l.entity_id = w.entity_id and l.created_at = w.created_at
  where w.way = 'driven' and l.status = 'logged' and l.occurred_on is null and l.rating is null and coalesce(l.note, '') = '' and l.fields - 'saw' = '{}'
    and not exists (select 1 from public.log_photos p where p.log_id = l.id) and not exists (select 1 from public.log_companions p where p.log_id = l.id)
$$;
revoke all on function public.sees_list(bigint), public.my_logs_on(bigint, bigint, text), public.my_ways_on(bigint, bigint, text), public.my_visits_with(bigint, bigint, text) from public, anon, authenticated;

-- What the question says before they go: how many, what is written down with them, what stays ticked and which other lists go down.
-- And what was taken off here before and can still come back.
create function public.my_list_ticks(p_list bigint, p_part bigint default null, p_fact text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id),
  on_it as materialized (select * from public.my_logs_on(p_list, p_part, p_fact)),
  ways as materialized (select * from public.my_ways_on(p_list, p_part, p_fact)),
  off as materialized (select o.log_id from on_it o where o.strip is null union select v.log_id from public.my_visits_with(p_list, p_part, p_fact) v),
  things as materialized (select o.thing from on_it o union select w.thing from ways w),
  said as (
    select l.rating is not null as rated, l.occurred_on is not null as dated, coalesce(l.note, '') <> '' as noted,
      (select count(*) from public.log_photos p where p.log_id = l.id) as photos
    from off join public.logs l on l.id = off.log_id
    union all
    select false, t.occurred_on is not null, coalesce(t.note, '') <> '', (select count(*) from public.way_photos p where p.user_id = t.user_id and p.way = t.way and p.entity_id = t.entity_id)
    from ways w join public.way_ticks t on t.user_id = (select id from me) and t.way = w.way and t.entity_id = w.entity_id),
  -- What nothing else of theirs ticks any more, up to the city and the country.
  reach as materialized (select r.entity_id, r.log_id in (select log_id from off) as goes from public.log_reach r where r.user_id = (select id from me) and r.status = 'logged'),
  gone as materialized (select distinct c.ancestor_id from reach r join public.containment_closure c on c.descendant_id = r.entity_id where r.goes),
  lost as materialized (select g.ancestor_id as id from gone g except select c.ancestor_id from reach r join public.containment_closure c on c.descendant_id = r.entity_id where not r.goes),
  less as (
    select l.name, count(distinct m.entity_id)::int as n from public.list_follows f join public.lists l on l.id = f.list_id
    join public.list_members m on m.list_id = f.list_id and not m.excluded
    where f.user_id = (select id from me) and f.list_id <> p_list
      and case when f.way is null then m.entity_id in (select id from lost)
        when f.way = (select w.way from ways w limit 1) then m.entity_id in (select thing from ways)
        else f.way = 'spotted' and m.entity_id in (select id from lost) and m.entity_id not in (select t.entity_id from public.way_ticks t where t.user_id = f.user_id and t.way = f.way) end
      and not exists (select 1 from public.list_tick_exceptions x where x.user_id = f.user_id and x.list_id = f.list_id and x.entity_id = m.entity_id)
    group by l.id, l.name),
  stay as (
    select count(*)::int as n from public.my_reached_for(p_list) r join public.list_members m on m.list_id = p_list and m.entity_id = r.entity_id and not m.excluded
    where not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select id from me) and x.list_id = p_list and x.entity_id = r.entity_id)
      and case when public.my_way(p_list) is null then r.entity_id not in (select id from lost)
        -- A car they drove still counts as spotted.
        else r.entity_id not in (select thing from ways) or public.my_way(p_list) = 'spotted' and r.entity_id in (select g.entity_id from public.my_reached_entities() g) end
      and not exists (select 1 from on_it o where o.thing = r.entity_id and o.strip is not null)
      and (p_part is null or exists (select 1 from public.list_member_places c where c.list_id = p_list and c.place_id = p_part and c.entity_id = r.entity_id offset 0))
      and (p_fact is null or exists (select 1 from public.entities e where e.id = r.entity_id and public.fact_matches(e.attributes, p_fact) offset 0)))
  select jsonb_build_object('n', (select count(*) from things), 'visits', (select count(*) from on_it),
    'rated', (select count(*) from said where rated), 'dated', (select count(*) from said where dated), 'noted', (select count(*) from said where noted), 'photos', (select coalesce(sum(photos), 0) from said),
    'stay', (select n from stay), 'less', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'n', x.n) order by x.n desc, x.name) from less x), '[]'),
    'back', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'n', t.things, 'until', (t.removed_at + interval '30 days')::date) order by t.removed_at desc)
      from public.removed_ticks t where t.user_id = (select id from me) and t.list_id = p_list and t.removed_at > now() - interval '30 days'), '[]'))
$$;

-- Takes them off. The same key twice does it once. The files of photos stay until they can't come back any more (scripts/backup).
create function public.my_list_ticks_off(p_key uuid, p_list bigint, p_part bigint default null, p_fact text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_logs bigint[]; v_strip bigint[]; v_word text; v_ways jsonb; v_things bigint[]; v_way text := public.my_way(p_list); v_n int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  select things into v_n from public.removed_ticks where id = p_key and user_id = me;
  if found then return v_n; end if;
  select array_agg(o.log_id) filter (where o.strip is null), array_agg(o.log_id) filter (where o.strip is not null), max(o.strip), array_agg(distinct o.thing)
    into v_logs, v_strip, v_word, v_things from public.my_logs_on(p_list, p_part, p_fact) o;
  if v_way is not null then
    select array_agg(v.log_id) into v_logs from public.my_visits_with(p_list, p_part, p_fact) v;
    select array_agg(distinct w.thing), jsonb_agg(w.entity_id) into v_things, v_ways from public.my_ways_on(p_list, p_part, p_fact) w;
  end if;
  v_n := coalesce(cardinality(v_things), 0);
  if v_n = 0 then return 0; end if;

  insert into public.removed_ticks (id, user_id, list_id, things, saved) select p_key, me, p_list, v_n, jsonb_build_object(
    'logs', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.logs g where g.id = any (v_logs)),
    'companions', (select coalesce(jsonb_agg(to_jsonb(g) order by g.id), '[]') from public.log_companions g where g.log_id = any (v_logs)),
    'prices', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.log_prices g where g.log_id = any (v_logs)),
    'photos', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.log_photos g where g.log_id = any (v_logs)),
    'ways', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.way_ticks g where g.user_id = me and g.way = v_way and v_ways @> to_jsonb(g.entity_id)),
    'way_photos', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.way_photos g where g.user_id = me and g.way = v_way and v_ways @> to_jsonb(g.entity_id)),
    'saw', (select coalesce(jsonb_agg(jsonb_build_object('log', g.id, 'word', v_word)), '[]') from public.logs g where g.id = any (v_strip)),
    -- Unticked on one list by hand: a log that comes back would clear that.
    'apart', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.list_tick_exceptions x where x.user_id = me and not x.by_rule and x.entity_id = any (v_things)));

  update public.logs g set fields = jsonb_set(g.fields, '{saw}', (g.fields -> 'saw') - v_word), updated_at = now() where g.id = any (v_strip) and g.user_id = me;
  delete from public.logs g where g.id = any (v_logs) and g.user_id = me;
  delete from public.way_photos g where g.user_id = me and g.way = v_way and v_ways @> to_jsonb(g.entity_id);
  delete from public.way_ticks g where g.user_id = me and g.way = v_way and v_ways @> to_jsonb(g.entity_id);
  return v_n;
end $$;

-- All of it as it was. What was ticked again since is not there twice, and details written down since stay.
create function public.my_list_ticks_back(p_key uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.removed_ticks; s jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own things' || me::text, 0));
  delete from public.removed_ticks where id = p_key and user_id = me and removed_at > now() - interval '30 days' returning * into r;
  if r.id is null then raise exception 'This can''t be undone any more'; end if;
  s := r.saved;
  -- A bare tick or a heart from after it gives way.
  delete from public.logs g where g.user_id = me and g.entity_id in (select (o ->> 'entity_id')::bigint from jsonb_array_elements(s -> 'logs') o)
    and g.created_at > r.removed_at and (g.status = 'wishlisted' or g.occurred_on is null and g.rating is null and coalesce(g.note, '') = '' and g.fields - 'saw' = '{}'
      and not exists (select 1 from public.log_photos p where p.log_id = g.id) and not exists (select 1 from public.log_companions p where p.log_id = g.id) and not exists (select 1 from public.log_prices p where p.log_id = g.id));
  insert into public.logs overriding system value select o.* from jsonb_populate_recordset(null::public.logs, s -> 'logs') o
    join public.entities e on e.id = o.entity_id join public.entity_types t on t.id = e.entity_type_id
    where o.user_id = me and (t.repeatable or not exists (select 1 from public.logs g where g.user_id = me and g.entity_id = o.entity_id and g.status = 'logged')) on conflict do nothing;
  insert into public.log_companions overriding system value select o.* from jsonb_populate_recordset(null::public.log_companions, s -> 'companions') o
    where exists (select 1 from public.logs g where g.id = o.log_id and g.user_id = me) on conflict do nothing;
  insert into public.log_prices select o.* from jsonb_populate_recordset(null::public.log_prices, s -> 'prices') o
    where exists (select 1 from public.logs g where g.id = o.log_id and g.user_id = me) on conflict do nothing;
  insert into public.log_photos overriding system value select o.* from jsonb_populate_recordset(null::public.log_photos, s -> 'photos') o
    where exists (select 1 from public.logs g where g.id = o.log_id and g.user_id = me) on conflict do nothing;
  insert into public.way_ticks as w select o.* from jsonb_populate_recordset(null::public.way_ticks, s -> 'ways') o
    where o.user_id = me and exists (select 1 from public.entities e where e.id = o.entity_id)
    on conflict (user_id, way, entity_id) do update set created_at = excluded.created_at, note = coalesce(w.note, excluded.note),
      occurred_precision = case when w.occurred_on is null then excluded.occurred_precision else w.occurred_precision end, occurred_on = coalesce(w.occurred_on, excluded.occurred_on);
  insert into public.way_photos overriding system value select o.* from jsonb_populate_recordset(null::public.way_photos, s -> 'way_photos') o
    where o.user_id = me and exists (select 1 from public.way_ticks w where w.user_id = me and w.way = o.way and w.entity_id = o.entity_id) on conflict do nothing;
  update public.logs g set fields = jsonb_set(g.fields, '{saw}', coalesce(g.fields -> 'saw', '[]') || (o -> 'word')), updated_at = now()
    from jsonb_array_elements(s -> 'saw') o where g.id = (o ->> 'log')::bigint and g.user_id = me and not coalesce(g.fields -> 'saw', '[]') ? (o ->> 'word');
  insert into public.list_tick_exceptions select o.* from jsonb_populate_recordset(null::public.list_tick_exceptions, s -> 'apart') o
    where o.user_id = me and exists (select 1 from public.lists l where l.id = o.list_id) on conflict do nothing;
  return r.things;
end $$;
revoke all on function public.my_list_ticks(bigint, bigint, text), public.my_list_ticks_off(uuid, bigint, bigint, text), public.my_list_ticks_back(uuid) from public, anon, authenticated;
grant execute on function public.my_list_ticks(bigint, bigint, text), public.my_list_ticks_off(uuid, bigint, bigint, text), public.my_list_ticks_back(uuid) to authenticated;
