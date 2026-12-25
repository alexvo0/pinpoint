-- What a tick on a list means (Alex, 25 December 2026). Two things, both simple:
-- 1. Cars and race tracks ask it when you follow a list of them: driven or spotted, visited or driven. One of the two per list.
--    The first is what a tick always was, so nothing changes for it. The second is a "way": list_follows.way.
-- 2. Who makes a list can pick the word that stands beside its count ("seen"). Only the word: it counts the same.
set lock_timeout = '8s';

alter table public.entity_types add column ways text[] check (ways is null or cardinality(ways) = 2);
comment on column public.entity_types.ways is 'What somebody can track on our lists of this category, asked on Follow. The first is an ordinary tick, the second a way (list_follows.way, way_ticks).';
update public.entity_types set ways = '{driven,spotted}', status_labels = status_labels || case when status_labels ->> 'logged' = 'Been in' then '{"logged": "Driven"}' else '{}' end::jsonb where key = 'car';
update public.entity_types set ways = '{visited,driven}' where key = 'race_track';

alter table public.lists add column tick_word text check (tick_word in ('visited', 'seen', 'done', 'read', 'tried', 'climbed', 'driven', 'spotted', 'flown', 'owned', 'played'));
alter table public.list_follows add column way text check (way in ('spotted', 'driven'));

-- A tick that is no log: a car you spotted, a track you drove on. A car you drove also counts as spotted, and a track you
-- drove on gets an ordinary log beside it, because you were there. Nothing else counts these rows, so spotting a car says
-- nothing about driving it. Only you read them; a profile shows the count, through profile_page().
create table public.way_ticks (
  user_id uuid not null references auth.users (id) on delete cascade,
  entity_id bigint not null references public.entities (id) on delete cascade,
  way text not null check (way in ('spotted', 'driven')),
  created_at timestamptz not null default now(),
  primary key (user_id, way, entity_id)
);
create index way_ticks_entity on public.way_ticks (entity_id);
alter table public.way_ticks enable row level security;
create policy "own way ticks" on public.way_ticks for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.way_ticks from anon, authenticated;
grant select, insert, delete on public.way_ticks to authenticated;
-- Every count per list asks list_follows what is tracked, also for somebody signed out. They have this right already.
grant select on public.list_follows to anon, authenticated;

alter table public.sent_logs add column way text, add column entity_id bigint;

create function public.way_things(p_user uuid, p_way text) returns table (entity_id bigint)
language sql stable security definer rows 100 set search_path = '' as $$
  select distinct coalesce(m.surviving_id, w.entity_id) from public.way_ticks w
  left join public.entity_merges m on m.merged_id = w.entity_id and m.unmerged_at is null
  where w.user_id = p_user and w.way = p_way
$$;
revoke execute on function public.way_things(uuid, text) from public, anon, authenticated;

create function public.my_way(p_list bigint) returns text language sql stable set search_path = '' as $$
  select f.way from public.list_follows f where f.user_id = (select auth.uid()) and f.list_id = p_list
$$;
create function public.my_way_things(p_way text) returns table (entity_id bigint, at timestamptz)
language sql stable rows 100 set search_path = '' as $$
  select coalesce(m.surviving_id, w.entity_id), max(w.created_at) from public.way_ticks w
  left join public.entity_merges m on m.merged_id = w.entity_id and m.unmerged_at is null
  where w.user_id = (select auth.uid()) and w.way = p_way
  group by 1
$$;

-- What counts on this list: everything you reached, and with a way that way. Driven on a track is only that; spotted has
-- what you drove as well.
create function public.my_reached_for(p_list bigint) returns table (entity_id bigint)
language sql stable rows 200 set search_path = '' as $$
  with w as materialized (select public.my_way(p_list) as way)
  select r.entity_id from w cross join lateral public.my_reached_entities() r where w.way is distinct from 'driven'
  union
  select t.entity_id from w cross join lateral public.my_way_things(w.way) t where w.way is not null
$$;
-- The same for several lists at once, only those with a way.
create function public.my_way_hits(p_lists bigint[]) returns table (list_id bigint, entity_id bigint)
language sql stable rows 100 set search_path = '' as $$
  select f.list_id, r.entity_id from public.list_follows f
  cross join lateral public.my_reached_for(f.list_id) r
  where f.user_id = (select auth.uid()) and f.way is not null and f.list_id = any (p_lists)
    and exists (select 1 from public.list_members m where m.list_id = f.list_id and m.entity_id = r.entity_id and not m.excluded offset 0)
$$;
-- my_logs_by_thing() for the rows of a list. With a way, "logged" is a tick of that way.
create function public.my_logs_for(p_list bigint)
returns table (entity_id bigint, logged boolean, wished boolean, rating smallint, last_at timestamptz, last_on date, logged_year integer)
language plpgsql stable set search_path = '' as $$
declare v_way text := public.my_way(p_list);
begin
  if v_way is null then return query select * from public.my_logs_by_thing(); return; end if;
  return query select coalesce(l.entity_id, t.entity_id), t.entity_id is not null, coalesce(l.wished, false), l.rating, coalesce(t.at, l.last_at),
      case when v_way = 'driven' then l.last_on end, case when v_way = 'driven' then l.logged_year end
    from public.my_logs_by_thing() l full join public.my_way_things(v_way) t on t.entity_id = l.entity_id;
end $$;

-- Ticks or unticks in a way.
create function public.my_tick_way(p_entity bigint, p_way text, p_on boolean) returns text
language plpgsql set search_path = '' as $$
declare me uuid := auth.uid(); v_at timestamptz;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_entity, 0));
  if p_on then
    insert into public.way_ticks (user_id, entity_id, way) values (me, p_entity, p_way) on conflict do nothing;
    delete from public.list_tick_exceptions x using public.list_follows f
      where x.user_id = me and x.entity_id = p_entity and f.user_id = me and f.list_id = x.list_id and f.way = p_way;
    -- You were there.
    if p_way = 'driven' then perform public.my_tick(p_entity, true); end if;
    return 'ok';
  end if;
  with gone as (
    delete from public.way_ticks w where w.user_id = me and w.way = p_way
      and (w.entity_id = p_entity or w.entity_id in (select m.merged_id from public.entity_merges m where m.surviving_id = p_entity and m.unmerged_at is null))
    returning w.created_at)
  select max(g.created_at) into v_at from gone g;
  -- The visit that came with this very tick goes along, as long as nothing was added to it.
  if p_way = 'driven' and exists (select 1 from public.logs l where l.user_id = me and l.entity_id = p_entity and l.status = 'logged' and l.created_at = v_at) then
    perform public.my_tick(p_entity, false);
  end if;
  return 'ok';
end $$;

-- Switches what a tick means on a list you follow. Null: the ordinary one. Your ticks of both stay.
create function public.my_set_way(p_list bigint, p_way text) returns void language plpgsql set search_path = '' as $$
begin
  if p_way is not null and not exists (
    select 1 from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
    where l.id = p_list and l.owner_id is null and l.left_at is null and t.ways[2] = p_way) then raise exception 'That can''t be tracked on this list'; end if;
  update public.list_follows set way = p_way where user_id = (select auth.uid()) and list_id = p_list;
end $$;

revoke execute on function public.my_tick_way(bigint, text, boolean), public.my_set_way(bigint, text) from public, anon;
grant execute on function public.my_tick_way(bigint, text, boolean), public.my_set_way(bigint, text) to authenticated;

-- The counts per list. A list with a way has its own things that count, all others go as before.
create or replace function public.my_lists_progress_in_parts(p_list_ids bigint[])
 RETURNS TABLE(list_id bigint, done integer, total integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- Kept apart and with "offset 0", so that the lists are looked up per thing reached and never read whole.
  with ways as materialized (
    select f.list_id from public.list_follows f where f.user_id = (select auth.uid()) and f.way is not null and f.list_id = any (p_list_ids)
  ),
  mine as materialized (
    select lm.list_id, r.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id from public.list_members m where m.entity_id = r.entity_id and not m.excluded offset 0) lm
    where lm.list_id not in (select w.list_id from ways w)
    union all
    select h.list_id, h.entity_id from public.my_way_hits(array(select w.list_id from ways w)) h
  ),
  hit as (
    select m.list_id, count(*)::int as n
    from mine m
    where m.list_id = any (p_list_ids)
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = m.list_id and x.entity_id = m.entity_id)
    group by m.list_id
  )
  select z.list_id, coalesce(h.n, 0), z.members
  from public.list_sizes z
  left join hit h on h.list_id = z.list_id
  where z.list_id = any (p_list_ids) and z.members > 0
$function$;

create or replace function public.my_followed_progress()
 RETURNS TABLE(list_id bigint, done integer, total integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with f as materialized (select x.list_id, x.whole, x.way from public.list_follows x where x.user_id = (select auth.uid())),
  ways as materialized (select f.list_id from f where f.way is not null and not f.whole),
  part as materialized (
    select c.list_id, c.part_id from public.list_part_choices c join f on f.list_id = c.list_id and not f.whole
    where c.user_id = (select auth.uid()) and c.shown
  ),
  hit as (
    select p.list_id, count(distinct pc.entity_id)::int as n
    from (
    select y.list_id, y.place_id, y.entity_id from public.my_reached_entities() r
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) y
    where y.list_id not in (select w.list_id from ways w)
    union all
    select x.list_id, x.place_id, x.entity_id from public.my_way_hits(array(select w.list_id from ways w)) h
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.list_id = h.list_id and m.entity_id = h.entity_id offset 0) x
    ) pc
    join part p on p.list_id = pc.list_id and p.part_id = pc.place_id
    join public.list_members lm on lm.list_id = pc.list_id and lm.entity_id = pc.entity_id and not lm.excluded
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = pc.list_id and x.entity_id = pc.entity_id)
    group by 1
  ),
  -- One part has its size ready; only several have to be read together.
  size as (
    select p.list_id, case when count(*) = 1 then (select c.members from public.list_place_counts c where c.list_id = p.list_id and c.place_id = min(p.part_id))
      else (select count(distinct m.entity_id)::int from public.list_member_places m join public.list_members lm on lm.list_id = m.list_id and lm.entity_id = m.entity_id and not lm.excluded
            where m.list_id = p.list_id and m.place_id = any (array_agg(p.part_id))) end as members
    from part p group by p.list_id
  )
  select p.list_id, p.done, p.total from public.my_lists_progress_in_parts(array(select f.list_id from f where f.whole)) p
  union all
  select s.list_id, coalesce(h.n, 0), s.members from size s left join hit h on h.list_id = s.list_id where s.members > 0
$function$;

create or replace function public.my_parts_progress(p_list_ids bigint[], p_part_ids bigint[])
 RETURNS TABLE(list_id bigint, part_id bigint, done integer, total integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with want as materialized (
    select distinct u.list_id, u.part_id from unnest(p_list_ids, p_part_ids) as u(list_id, part_id)
    where u.list_id is not null and u.part_id is not null
  ),
  ways as materialized (
    select f.list_id from public.list_follows f where f.user_id = (select auth.uid()) and f.way is not null and f.list_id = any (p_list_ids)
  ),
  -- Kept apart so that the planner looks places up per thing reached, and never reads a whole part.
  mine as materialized (
    select pc.list_id, pc.place_id, pc.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) pc
    where pc.list_id not in (select w.list_id from ways w)
    union all
    select x.list_id, x.place_id, x.entity_id from public.my_way_hits(array(select w.list_id from ways w)) h
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.list_id = h.list_id and m.entity_id = h.entity_id offset 0) x
  ),
  hit as (
    select w.list_id, w.part_id, count(distinct pc.entity_id)::int as n
    from mine pc
    join want w on w.list_id = pc.list_id and w.part_id = pc.place_id
    join public.list_members lm on lm.list_id = pc.list_id and lm.entity_id = pc.entity_id and not lm.excluded
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = pc.list_id and x.entity_id = pc.entity_id)
    group by 1, 2
  )
  select w.list_id, w.part_id, coalesce(h.n, 0), c.members
  from want w
  join public.list_place_counts c on c.list_id = w.list_id and c.place_id = w.part_id
  left join hit h on h.list_id = w.list_id and h.part_id = w.part_id
$function$;

create or replace function public.my_list_lines(p_list_ids bigint[])
 RETURNS TABLE(list_id bigint, part_id bigint, name text, code text, done integer, total integer, fact text, own text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with ways as materialized (
    select f.list_id from public.list_follows f where f.user_id = (select auth.uid()) and f.way is not null and f.list_id = any (p_list_ids)
  ),
  mine as materialized (
    select pc.list_id, pc.place_id, pc.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) pc
    where pc.list_id = any (p_list_ids) and pc.list_id not in (select w.list_id from ways w)
    union all
    select x.list_id, x.place_id, x.entity_id from public.my_way_hits(array(select w.list_id from ways w)) h
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.list_id = h.list_id and m.entity_id = h.entity_id offset 0) x
  ),
  -- Looked up once for each thing on a list, however many places it is in.
  counts as materialized (
    select x.list_id, x.entity_id from (select distinct m.list_id, m.entity_id from mine m) x
    where exists (select 1 from public.list_members lm where lm.list_id = x.list_id and lm.entity_id = x.entity_id and not lm.excluded offset 0)
      and not exists (select 1 from public.list_tick_exceptions t
                      where t.user_id = (select auth.uid()) and t.list_id = x.list_id and t.entity_id = x.entity_id)
  ),
  hit as materialized (
    select m.list_id, m.place_id, count(distinct m.entity_id)::int as n
    from mine m
    where (m.list_id, m.entity_id) in (select c.list_id, c.entity_id from counts c)
    group by 1, 2
  ),
  choice as materialized (
    select c.list_id, c.part_id, c.shown from public.list_part_choices c
    where c.user_id = (select auth.uid()) and c.list_id = any(p_list_ids)
  ),
  -- Only lists where something is ticked can get lines by themselves.
  open as materialized (
    select x.list_id, z.members as n from (select distinct h.list_id from hit h) x
    cross join lateral (select s.members from public.list_sizes s where s.list_id = x.list_id offset 0) z
    where public.list_follow_mode(x.list_id) <> 'whole'
      and not exists (select 1 from public.list_follows f where f.user_id = (select auth.uid()) and f.list_id = x.list_id and not f.whole)
  ),
  cand as materialized (
    select h.list_id, h.place_id, h.n, t.key as type_key, c.members
    from hit h
    join open o on o.list_id = h.list_id
    -- A place that holds the whole list is no part of it.
    cross join lateral (select x.members from public.list_place_counts x
      where x.list_id = h.list_id and x.place_id = h.place_id and x.members >= 10 and x.members < o.n offset 0) c
    cross join lateral (select x.entity_type_id from public.entities x where x.id = h.place_id offset 0) e
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'state', 'city')
  ),
  -- Every place that holds one of these, with the ticks of that one.
  above as materialized (
    select b.list_id, cc.ancestor_id, b.n from cand b
    cross join lateral (select x.ancestor_id from public.containment_closure x
      where x.descendant_id = b.place_id and x.kind = 'geographic' and x.depth > 0 offset 0) cc
  ),
  auto as materialized (
    select a.list_id, a.place_id,
           row_number() over (partition by a.list_id order by a.n desc, a.n::float / a.members desc, a.place_id) as nr
    from cand a
    where (a.list_id, a.place_id, a.n) not in (select x.list_id, x.ancestor_id, x.n from above x)
      and (a.type_key <> 'continent' or a.list_id not in (select b.list_id from cand b where b.type_key <> 'continent'))
  ),
  line as materialized (
    select c.list_id, c.part_id from choice c where c.shown
    union
    select a.list_id, a.place_id from auto a where a.nr <= 3
      and not exists (select 1 from choice c where c.list_id = a.list_id and c.part_id = a.place_id and not c.shown)
  )
  select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members, e.fact, e.own
  from line l
  cross join lateral (select x.members from public.list_place_counts x where x.list_id = l.list_id and x.place_id = l.part_id offset 0) c
  cross join lateral (select x.name, x.code, x.fact, x.own from public.part_names x where x.id = l.part_id offset 0) e
  left join hit h on h.list_id = l.list_id and h.place_id = l.part_id
  order by l.list_id, coalesce(h.n, 0) desc, e.name
$function$;

create or replace function public.my_ticked_points(p_list_id bigint, p_part bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_array(
      round(((e.lng::double precision + 180) / 360 * 1000)::numeric, 2),
      round(((1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, e.lat::double precision))) / 2)) / pi()) / 2 * 1000)::numeric, 2))), '[]')
  from public.my_reached_for(p_list_id) r
  cross join lateral (select m.entity_id from public.list_members m where m.list_id = p_list_id and m.entity_id = r.entity_id and not m.excluded offset 0) lm
  join public.entities e on e.id = lm.entity_id and e.lat is not null and e.lng is not null
  where not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id)
    and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
$function$;

create or replace function public.my_type_ticks(p_list bigint)
 RETURNS TABLE(part_id bigint, n integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select pc.place_id, count(*)::int
  from public.my_reached_for(p_list) r
  cross join lateral (select m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id and m.list_id = p_list offset 0) pc
  join public.category_types t on t.id = pc.place_id
  where exists (select 1 from public.list_members lm where lm.list_id = p_list and lm.entity_id = pc.entity_id and not lm.excluded offset 0)
    and not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = pc.entity_id)
  group by 1
$function$;

create or replace function public.my_part_pills(p_list bigint, p_city bigint DEFAULT NULL::bigint)
 RETURNS TABLE(entity_id bigint, name text, part_type text, members integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with hit as materialized (
    select pc.place_id, count(distinct pc.entity_id) as n
    from public.my_reached_for(p_list) r
    -- offset 0: looks up the few things you reached, instead of reading every place of the list.
    cross join lateral (select m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id and m.list_id = p_list offset 0) pc
    where exists (select 1 from public.list_members lm where lm.list_id = p_list and lm.entity_id = pc.entity_id and not lm.excluded offset 0)
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = pc.entity_id)
    group by 1
  ),
  shown as materialized (select f.id from public.my_shown_parts(p_list) f(id)),
  size as materialized (
    select z.members as n, least(10, greatest(2, z.members / 10)) as least from public.list_sizes z where z.list_id = p_list
  ),
  -- The only places that can be shown: where you ticked, what you chose, the city you are in, what those are in, every
  -- country and continent, and the largest of the rest. The thousands of small places stay unread.
  few as materialized (
    select h.place_id from hit h
    union
    select cc.ancestor_id from (select s.id from shown s union select p_city) a(id)
    cross join lateral (select x.ancestor_id from public.containment_closure x where x.descendant_id = a.id and x.kind = 'geographic' offset 0) cc
    union
    select e.id from public.entity_types t
    cross join lateral (select x.id from public.entities x where x.entity_type_id = t.id offset 0) e
    where t.key in ('continent', 'country', 'territory', 'state')
    union
    (select big.place_id from size z
     cross join lateral (
       select x.place_id from public.list_place_counts x
       where x.list_id = p_list and x.members < z.n and x.members >= z.least
         and exists (select 1 from public.entities e join public.entity_types t on t.id = e.entity_type_id
                     where e.id = x.place_id and t.key = 'city' offset 0)
       order by x.members desc, x.place_id
       limit 8) big)
  ),
  cand as materialized (
    select c.place_id, e.canonical_name as name, case t.key when 'territory' then 'country' else t.key end as kind, c.members
    from size z
    cross join few
    cross join lateral (select x.place_id, x.members from public.list_place_counts x
      where x.list_id = p_list and x.place_id = few.place_id and x.members < z.n and x.members >= z.least offset 0) c
    cross join lateral (select x.canonical_name, x.entity_type_id from public.entities x where x.id = c.place_id offset 0) e
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'state', 'city')
  ),
  mine as materialized (
    select c.*, coalesce(h.n, 0) as n, c.place_id in (select id from shown) as followed
    from cand c
    left join hit h using (place_id)
    where h.n > 0 or c.place_id in (select id from shown)
  ),
  -- Every place that holds one of mine, with the ticks of that one.
  above as materialized (
    select cc.ancestor_id, b.n from mine b
    cross join lateral (select x.ancestor_id from public.containment_closure x
      where x.descendant_id = b.place_id and x.kind = 'geographic' and x.depth > 0 offset 0) cc
  ),
  -- Of a place and one inside it with the same ticks the inner one says more, and a continent only comes when nothing smaller does.
  fits as materialized (
    select a.place_id, a.followed, row_number() over (order by a.followed desc, a.n desc, a.n::float / a.members desc, a.place_id) as nr
    from mine a
    where a.followed
      or (a.kind <> 'continent' or not exists (select 1 from mine b where b.kind <> 'continent'))
        and (a.place_id, a.n) not in (select ancestor_id, n from above)
  ),
  near as materialized (
    select c.place_id from cand c
    join public.containment_closure cc on cc.descendant_id = p_city and cc.ancestor_id = c.place_id and cc.kind = 'geographic'
    where c.kind <> 'continent'
    order by cc.depth, c.members limit 1
  ),
  yours as materialized (
    select place_id, nr from fits
    where nr <= case when exists (select 1 from near where place_id not in (select place_id from fits where nr <= 3)) and not (nr = 3 and followed) then 2 else 3 end
    union all
    select place_id, 4 from near where place_id not in (select place_id from fits where nr <= 3)
  ),
  more as (
    select c.place_id, 4 + row_number() over (order by up.depth nulls last, c.kind = 'continent' desc, c.kind = 'country' desc, c.members desc, c.place_id) as nr
    from cand c
    left join (
      select cc.ancestor_id, min(cc.depth) as depth from yours y
      cross join lateral (select x.ancestor_id, x.depth from public.containment_closure x
        where x.descendant_id = y.place_id and x.kind = 'geographic' and x.depth > 0 offset 0) cc
      group by 1) up on up.ancestor_id = c.place_id
    where c.place_id not in (select place_id from yours)
  ),
  pick as materialized (
    select * from yours
    union all
    select * from more where nr - 4 <= case (select count(*) from yours) when 0 then 3 when 1 then 1 else 0 end
  )
  select c.place_id, c.name, c.kind, c.members
  from pick x join cand c using (place_id)
  order by x.nr
  limit 3
$function$;

create or replace function public.my_list_points(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_max integer DEFAULT 4000, p_fact text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with r as (select entity_id from public.my_reached_for(p_list_id)),
  pts as (
    select (lm.lng::double precision + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, lm.lat::double precision))) / 2)) / pi()) / 2 * 1000 as y,
           lm.entity_id in (select entity_id from r) and not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id) as done
    from public.list_members lm
    where lm.list_id = p_list_id and not lm.excluded and lm.lat is not null and lm.lng is not null
      and (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  n as (select count(*) as c from pts),
  cell as (select case when (select c from n) <= p_max then 0 else greatest(1.0, sqrt((select c from n)::float / p_max) * 4) end as s)
  select jsonb_build_object('count', (select c from n), 'grouped', (select s from cell) > 0, 'points', coalesce(jsonb_agg(p), '[]'::jsonb))
  from (
    select jsonb_build_array(round(avg(x)::numeric, 2), round(avg(y)::numeric, 2), count(*) filter (where done), count(*)) as p
    from pts, cell
    group by case when cell.s = 0 then x else floor(x / cell.s) end, case when cell.s = 0 then y else floor(y / cell.s) end
  ) g
$function$;

create or replace function public.my_list_map(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_west double precision DEFAULT '-180'::integer, p_south double precision DEFAULT '-90'::integer, p_east double precision DEFAULT 180, p_north double precision DEFAULT 90, p_cell double precision DEFAULT 10, p_whole integer DEFAULT 4000, p_single integer DEFAULT 600, p_fact text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with size as (
    select coalesce(case when p_part is null
      then (select z.members from public.list_sizes z where z.list_id = p_list_id)
      else (select c.members from public.list_place_counts c where c.list_id = p_list_id and c.place_id = p_part)
    end, 0) <= p_whole as whole
  ),
  r as (select entity_id from public.my_reached_for(p_list_id)),
  -- Only a list with countries on it needs their codes.
  land as materialized (
    select e.id, e.natural_key from public.entity_types t join public.entities e on e.entity_type_id = t.id
    where t.key = 'country' and exists (select 1 from public.list_types ty where ty.list_id = p_list_id and ty.entity_type_id = t.id)
  ),
  pts as materialized (
    select lm.entity_id as id, lm.lng, lm.lat, land.natural_key as iso,
           -- Web Mercator on a 1000 x 1000 square, as in src/lib/geo.ts.
           (lm.lng + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, lm.lat))) / 2)) / pi()) / 2 * 1000 as y,
           lm.entity_id in (select entity_id from r) and not exists (
             select 1 from public.list_tick_exceptions x
             where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id) as done
    from public.list_members lm
    left join land on land.id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded and lm.lat is not null and lm.lng is not null
      and (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and ((select whole from size) or (lm.lng between p_west and p_east and lm.lat between p_south and p_north))
      and (p_part is null or exists (
        select 1 from public.list_member_places pc
        where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  grid as (
    select not (select whole from size) and (select count(*) from pts) > p_single as on_grid, greatest(p_cell, 0.0001) as cell
  )
  -- One point: [lng, lat, how many done, how many, id when it is one thing, ISO code when it is a country].
  select jsonb_build_object('whole', (select whole from size), 'points', coalesce(jsonb_agg(g.p), '[]'::jsonb))
  from (
    select jsonb_build_array(round(avg(lng)::numeric, 5), round(avg(lat)::numeric, 5), count(*) filter (where done), count(*),
                             case when count(*) = 1 then min(id)::text end, min(iso)) as p
    from pts, grid
    group by case when on_grid then floor(x / cell) else id end, case when on_grid then floor(y / cell) end
  ) g
$function$;

create or replace function public.my_list_page(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_filter text DEFAULT 'all'::text, p_sort text DEFAULT 'az'::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 16, p_offset integer DEFAULT 0, p_fact text DEFAULT NULL::text, p_only bigint[] DEFAULT NULL::bigint[], p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with r as (select entity_id from public.my_reached_for(p_list_id)),
  -- Where to measure from, only for the order "near".
  spot as (select case when p_sort = 'near' and p_lat between -90 and 90 and p_lng between -180 and 180
    then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography end as g),
  mine as (select * from public.my_logs_for(p_list_id)),
  off as (
    select x.entity_id from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id
  ),
  qs as (select nullif(public.f_unaccent(trim(coalesce(p_q, ''))), '') as q),
  -- Things on the list found through a place name ("Italy", a city): only when searching.
  qplace as (
    select distinct pc.entity_id from qs, public.list_member_places pc
    join public.entities pe on pe.id = pc.place_id
    where qs.q is not null and pc.list_id = p_list_id and pe.name_key ~>=~ qs.q and pe.name_key ~<~ (qs.q || chr(1114111))
  ),
  -- The countries you have been to first, so their type is looked up once and not for everything in them.
  been as materialized (
    select r.entity_id from r join public.entities pe on pe.id = r.entity_id
    join public.entity_types pt on pt.id = pe.entity_type_id and pt.key in ('country', 'territory')
    where p_sort = 'logged'
  ),
  near as (
    select distinct pc.entity_id from been
    cross join lateral (select x.entity_id from public.list_member_places x where x.list_id = p_list_id and x.place_id = been.entity_id offset 0) pc
    where p_only is null
    union
    select o.id from unnest(p_only) o(id)
    where exists (
      select 1 from (select x.place_id from public.list_member_places x where x.entity_id = o.id and x.list_id = p_list_id offset 0) pc
      where pc.place_id in (select entity_id from been))
  ),
  base as (
    select lm.entity_id, lm.rank, lm.sort_key as sort_name, lm.year_num as year,
           r.entity_id is not null and off.entity_id is null as done, lm.entity_id in (select entity_id from near) as near, coalesce(mine.logged, false) as logged,
           coalesce(mine.wished, false) as wished, mine.rating, mine.last_at, mine.logged_year,
           case when p_sort = 'near' then extensions.st_setsrid(extensions.st_makepoint(lm.lng, lm.lat), 4326)::extensions.geography operator(extensions.<->) (select g from spot) end as metres
    from (
      select a.entity_id, a.rank, a.sort_key, a.year_num, a.lat, a.lng from public.list_members a where p_only is null and a.list_id = p_list_id and not a.excluded
      union all
      select a.entity_id, a.rank, a.sort_key, a.year_num, a.lat, a.lng from unnest(p_only) o(id)
        cross join lateral (select x.* from public.list_members x where x.list_id = p_list_id and x.entity_id = o.id and not x.excluded offset 0) a
    ) lm
    left join r on r.entity_id = lm.entity_id
    left join mine on mine.entity_id = lm.entity_id
    left join off on off.entity_id = lm.entity_id
    where (p_fact is null or exists (select 1 from public.entities e where e.id = lm.entity_id and public.fact_matches(e.attributes, p_fact)))
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  stats as (
    select count(*)::int as total, count(*) filter (where done)::int as done,
           count(*) filter (where done and not logged)::int as through,
           bool_or(rank is not null) as ranked, count(year) > count(*) / 2 as years, bool_or(rating is not null) as rated
    from base
  ),
  shut as (
    select e.id from public.entities e
    where p_sort = 'near' and e.attributes ? 'closed' and public.is_closed(e.attributes)
      and e.entity_type_id in (select ty.entity_type_id from public.list_types ty where ty.list_id = p_list_id)
  ),
  hit as (
    select b.* from base b, qs
    where case when qs.q is not null then
                 exists (select 1 from public.entities e2 where e2.id = b.entity_id and e2.name_key like '%' || qs.q || '%')
                 or b.entity_id in (select entity_id from qplace)
               when p_filter = 'logged' then done
               when p_filter = 'through' then done and not logged
               when p_filter = 'notyet' then not done
               when p_filter = 'later' then wished and not done
               else true end
      and (p_sort <> 'near' or qs.q is not null or b.entity_id not in (select id from shut))
  ),
  page as (
    select * from hit
    order by
      case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
      case when p_sort = 'newest' then year end desc nulls last,
      case when p_sort = 'oldest' then year end asc nulls last,
      case when p_sort = 'stars' then rating end desc nulls last, case when p_sort = 'stars' then case when logged then 0 when done then 1 else 2 end end,
      case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
      case when p_sort = 'logged' then near end desc,
      metres nulls last, sort_name, entity_id
    limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  ),
  shown as (
    select p.*, e.canonical_name as name, e.slug, t.key as type_key,
           e.attributes->>'address' as street, nullif(e.attributes->>'city', '') as city_attr,
           e.attributes->>'closed' as closed, e.attributes->>'reopens' as reopens
    from page p join public.entities e on e.id = p.entity_id join public.entity_types t on t.id = e.entity_type_id
  ),
  -- Why a row is ticked without a log of its own: your most telling log inside it (reason_rank()), and how many things there are.
  -- Only for the rows of this page, and only from your own logs.
  via as (
    select p.entity_id, count(distinct i.id)::int as n, (array_agg(i.canonical_name order by public.reason_rank(it.key), cc.depth, m.last_on desc nulls last, m.last_at desc, i.id))[1] as name
    from (select entity_id, entity_id as thing_id, last_on, last_at from mine where logged
          union all select k.entity_id, k.thing_id, k.last_on, k.last_at from public.my_linked() k) m
    -- From your logs up, not from a country down to everything in it.
    cross join lateral (select x.ancestor_id, x.descendant_id, x.depth from public.containment_closure x where x.descendant_id = m.entity_id offset 0) cc
    join page p on p.entity_id = cc.ancestor_id
    join public.entities i on i.id = m.thing_id
    join public.entity_types it on it.id = i.entity_type_id
    where p.done and not p.logged
    group by p.entity_id
  )
  select jsonb_build_object(
    'total', s.total, 'done', s.done, 'through', s.through, 'ranked', s.ranked, 'years', s.years, 'rated', s.rated,
    -- Your logs of the things on it: how many concerts, on a list of artists.
    'visits', (select count(*) from public.log_reach g where g.user_id = (select auth.uid()) and g.status = 'logged' and not g.linked
      and exists (select 1 from public.list_members m where m.list_id = p_list_id and m.entity_id = g.entity_id and not m.excluded offset 0)
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = g.entity_id offset 0))),
    'matched', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', entity_id::text, 'name', name, 'slug', slug, 'rank', rank, 'type', type_key, 'done', done, 'logged', logged,
        'wished', wished, 'rating', rating, 'year', year, 'logged_year', logged_year, 'metres', round(metres),
        'moments', case when logged then public.my_moments(entity_id, type_key) end,
        'closed', closed, 'reopens', reopens, 'street', street, 'place', coalesce(
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
           where cc.descendant_id = shown.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          city_attr,
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
           where cc.descendant_id = shown.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          (select case jsonb_array_length(tc) when 0 then null when 1 then tc -> 0 ->> 'name' else jsonb_array_length(tc) || ' countries' end
           from public.thing_countries(shown.entity_id) tc)),
        'note', (select nt.note from public.list_members nt where nt.list_id = p_list_id and nt.entity_id = shown.entity_id), 'via', (select jsonb_build_object('name', via.name, 'n', via.n) from via where via.entity_id = shown.entity_id),
        'country', coalesce((select min(c.natural_key) from public.containment_closure cc
                      join public.entities c on c.id = cc.ancestor_id
                      join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('country', 'territory')
                    where cc.descendant_id = shown.entity_id and cc.kind = 'geographic'),
          (select case when jsonb_array_length(tc) = 1 then tc -> 0 ->> 'code' end from public.thing_countries(shown.entity_id) tc)))
      order by
        case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
        case when p_sort = 'newest' then year end desc nulls last,
        case when p_sort = 'oldest' then year end asc nulls last,
        case when p_sort = 'stars' then rating end desc nulls last, case when p_sort = 'stars' then case when logged then 0 when done then 1 else 2 end end,
        case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
        case when p_sort = 'logged' then near end desc,
        metres nulls last, sort_name, entity_id) from shown), '[]'::jsonb))
  from stats s
$function$;

create or replace function public.my_list_things(p_list_id bigint, p_ids bigint[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with way as materialized (select public.my_way(p_list_id) as w),
  mine as (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id, max(l.rating) as rating, max(l.created_at) as last_at, max(l.occurred_on) as last_on
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.status = 'logged'
    group by 1
  ),
  -- Everything of yours that ticks one of these things: the log itself, or one inside it.
  hit as (
    select cc.ancestor_id as entity_id, m.entity_id as inner_id, max(m.last_at) as last_at, max(m.last_on) as last_on, min(cc.depth) as depth
    from mine m
    join public.containment_closure cc on cc.descendant_id = m.entity_id and cc.ancestor_id = any(p_ids)
    group by 1, 2
    union all
    select cc.ancestor_id, k.thing_id, max(k.last_at), max(k.last_on), min(cc.depth)
    from public.my_linked() k
    join public.containment_closure cc on cc.descendant_id = k.entity_id and cc.ancestor_id = any(p_ids)
    where not exists (select 1 from public.containment_closure o where o.descendant_id = k.thing_id and o.ancestor_id = cc.ancestor_id)
    group by 1, 2
  ),
  things as (
    select e.id, e.canonical_name, e.slug, t.key, e.sort_key,
           nullif(substring(coalesce(e.attributes->>'year', e.attributes->>'dateInscribed') from '^\d{4}'), '')::int as year,
           case when (select w from way) is null then mine.entity_id is not null else e.id in (select t.entity_id from public.my_way_things((select w from way)) t) end as logged, mine.rating,
           case when (select w from way) is null then exists (select 1 from hit where hit.entity_id = e.id) else e.id in (select t.entity_id from public.my_reached_for(p_list_id) t) end and not exists (
             select 1 from public.list_tick_exceptions x
             where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = e.id) as done
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join mine on mine.entity_id = e.id
    where lm.list_id = p_list_id and not lm.excluded and lm.entity_id = any(p_ids)
    order by e.sort_key, e.id limit 20
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', th.id::text, 'name', th.canonical_name, 'slug', th.slug, 'type', th.key, 'year', th.year,
    'done', th.done, 'logged', th.logged, 'rating', th.rating,
    'place', coalesce((select string_agg(p.name, ', ' order by p.city desc) from (
        select distinct on (ct.key) c.canonical_name as name, ct.key = 'city' as city
        from public.containment_closure cc
        join public.entities c on c.id = cc.ancestor_id
        join public.entity_types ct on ct.id = c.entity_type_id and ct.key in ('city', 'country')
        where cc.descendant_id = th.id and cc.kind = 'geographic' and cc.depth > 0
        order by ct.key, cc.depth, c.id) p),
      (select case jsonb_array_length(tc) when 0 then null when 1 then tc -> 0 ->> 'name' else jsonb_array_length(tc) || ' countries' end
       from public.thing_countries(th.id) tc)),
    'via', case when th.done and not th.logged then (
        select jsonb_build_object('name', (array_agg(i.canonical_name order by public.reason_rank(it.key), h.depth, h.last_on desc nulls last, h.last_at desc, i.id))[1], 'n', count(*))
        from hit h join public.entities i on i.id = h.inner_id join public.entity_types it on it.id = i.entity_type_id where h.entity_id = th.id) end
  ) order by th.sort_key, th.id), '[]'::jsonb)
  from things th
$function$;

create or replace function public.facts_of(p_user uuid, p_list_id bigint, p_part bigint, p_others boolean, p_home boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with way as materialized (select f.way as w from public.list_follows f where f.user_id = p_user and f.list_id = p_list_id and f.way is not null),
  own as materialized (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id, l.id, l.rating, l.created_at,
           case when l.occurred_precision <> 'unknown' then l.occurred_on end as day
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    -- What others don't see doesn't count for them either: private logs, and things that are still a draft.
    join public.entities e on e.id = coalesce(mg.surviving_id, l.entity_id) and (not p_others or nullif(e.status, 'draft') is not null)
    where l.user_id = p_user and l.status = 'logged' and (not p_others or nullif(l.visibility, 'private') is not null)
  ),
  reached as materialized (
    select distinct cc.ancestor_id as entity_id
    from (select entity_id from own
      union
      select k.entity_id from public.log_reach k join public.entities e on e.id = k.entity_id and (not p_others or nullif(e.status, 'draft') is not null)
      where k.user_id = p_user and k.linked and k.status = 'logged' and (not p_others or nullif(k.visibility, 'private') is not null)) o
    join public.containment_closure cc on cc.descendant_id = o.entity_id
  ),
  done as materialized (
    select r.entity_id
    from (select x.entity_id from reached x where not exists (select 1 from way where w = 'driven')
      union
      select t.entity_id from way cross join lateral public.way_things(p_user, way.w) t) r
    cross join lateral (select 1 from public.list_members m where m.entity_id = r.entity_id and m.list_id = p_list_id and not m.excluded offset 0) lm
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = p_user and x.list_id = p_list_id and x.entity_id = r.entity_id)
      and (p_part is null or exists (select 1 from public.list_member_places pc
                                     where pc.entity_id = r.entity_id and pc.list_id = p_list_id and pc.place_id = p_part))
  ),
  thing as materialized (
    select e.id, e.lat, e.lng, e.year_num, e.attributes, e.canonical_name as name,
           jsonb_build_object('id', e.id::text, 'name', e.canonical_name, 'slug', e.slug, 'type', t.key, 'street', e.attributes ->> 'address', 'city', e.attributes ->> 'city') as ref
    from done d join public.entities e on e.id = d.entity_id join public.entity_types t on t.id = e.entity_type_id
  ),
  place as materialized (
    select d.entity_id, p.id, p.canonical_name as name, case t.key when 'territory' then 'country' else t.key end as kind
    from done d
    cross join lateral (select lp.place_id from public.list_member_places lp where lp.entity_id = d.entity_id and lp.list_id = p_list_id offset 0) x
    join public.entities p on p.id = x.place_id
    join public.entity_types t on t.id = p.entity_type_id
    where t.key in ('continent', 'country', 'territory', 'city')
  ),
  per_place as (select kind, id, name, count(distinct entity_id)::int as n from place group by kind, id, name),
  places as (
    select jsonb_object_agg(kind, jsonb_build_object('n', n, 'top', top, 'most', most)) as j
    from (select kind, count(*)::int as n, (array_agg(name order by per_place.n desc, name))[1] as top, max(per_place.n) as most
          from per_place group by kind) g
  ),
  -- Points on a ball, so that the furthest two are the two with the smallest product. Past 400 things one per degree is
  -- enough, which keeps comparing all of them with each other quick.
  spot as materialized (
    select distinct on (case when (select count(*) from done) > 400 then round(lat)::text || ' ' || round(lng)::text else id::text end)
           ref, name, cos(radians(lat)) * cos(radians(lng)) as x, cos(radians(lat)) * sin(radians(lng)) as y, sin(radians(lat)) as z
    from thing where lat is not null and lng is not null
  ),
  -- Only the city somebody filled in themselves. Nobody is asked for it here.
  home as materialized (
    select cos(radians(c.lat)) * cos(radians(c.lng)) as x, cos(radians(c.lat)) * sin(radians(c.lng)) as y, sin(radians(c.lat)) as z
    from public.profile_places pp join public.entities c on c.id = pp.city_id
    where p_home and pp.user_id = p_user and c.lat is not null and c.lng is not null
  ),
  far as (
    select jsonb_build_object('km', 6371 * acos(greatest(-1, least(1, dot))), 'a', a, 'b', b) as j
    from ((select s.x * h.x + s.y * h.y + s.z * h.z as dot, s.ref as a, null::jsonb as b
           from spot s, home h order by 1, s.name limit 1)
          union all
          (select a.x * b.x + a.y * b.y + a.z * b.z, a.ref, b.ref
           from spot a join spot b on a.ref ->> 'id' < b.ref ->> 'id'
           where not exists (select 1 from home) order by 1, a.name, b.name limit 1)) f
  ),
  num as (
    select k.key, (t.attributes ->> k.key)::numeric as v, t.ref, t.name
    from thing t
    cross join (values ('capacity'), ('height_m'), ('length_km'), ('pieces'), ('first_year'), ('year'), ('dateInscribed')) k(key)
    where t.attributes ->> k.key ~ '^\d{1,9}(\.\d+)?$'
  ),
  nums as (
    select jsonb_object_agg(key, j) as j
    from (select key, jsonb_build_object('n', count(*), 'sum', sum(v), 'max', max(v), 'max_ref', (array_agg(ref order by v desc, name))[1],
                                         'min', min(v), 'min_ref', (array_agg(ref order by v, name))[1]) as j
          from num group by key) g
  ),
  grouped as (
    select k.key, t.attributes ->> k.key as name, count(*)::int as n
    from thing t cross join (values ('make'), ('author')) k(key)
    where nullif(t.attributes ->> k.key, '') is not null group by 1, 2
  ),
  groups as (
    select jsonb_object_agg(key, jsonb_build_object('n', n, 'top', top, 'most', most)) as j
    from (select key, count(*)::int as n, (array_agg(name order by grouped.n desc, name))[1] as top, max(grouped.n) as most
          from grouped group by key) g
  ),
  decade as (
    select jsonb_build_object('from', year_num / 10 * 10, 'most', count(*)) as j
    from thing where year_num is not null group by year_num / 10 order by count(*) desc, year_num / 10 desc limit 1
  ),
  mine as materialized (
    select t.id, t.ref, t.name, o.rating, o.created_at, o.day from own o join thing t on t.id = o.entity_id
  )
  select jsonb_build_object(
    'done', (select count(*)::int from done),
    'places', coalesce((select j from places), '{}'),
    'far', (select j from far),
    'nums', coalesce((select j from nums), '{}'),
    'groups', coalesce((select j from groups), '{}'),
    'decade', (select j from decade),
    'first', (select jsonb_build_object('year', extract(year from day)::int, 'ref', ref) from mine where day is not null order by day, created_at limit 1),
    'price', case when p_home then (
      select jsonb_build_object('amount', x.amount, 'currency', x.currency, 'eur', round(x.eur, 2), 'ref', x.ref)
      from (select c.amount, c.currency, t.ref, o.created_at, case when c.currency = 'EUR' then c.amount else c.amount / r.per_euro end as eur,
                   min(c.currency) over () = max(c.currency) over () as same
            from own o join thing t on t.id = o.entity_id join public.log_prices c on c.log_id = o.id
            left join lateral (select cr.per_euro from public.currency_rates cr
                               where cr.currency = c.currency and extract(year from coalesce(o.day, o.created_at))::int - cr.year in (0, 1)
                               order by cr.year desc limit 1) r on true) x
      where x.same or x.eur is not null
      order by case when x.same then x.amount else x.eur end desc, x.created_at limit 1) end,
    'dated', (select count(distinct id)::int from mine where day is not null),
    'best_year', (select jsonb_build_object('year', extract(year from day)::int, 'n', count(distinct id)) from mine
                  where day is not null group by extract(year from day) order by count(distinct id) desc, extract(year from day) desc limit 1),
    'visits', (select jsonb_build_object('n', count(*), 'ref', ref) from mine group by id, ref, name having count(*) > 1 order by count(*) desc, name limit 1),
    'rated', (select jsonb_build_object('rating', rating, 'n', count(*) over (), 'ref', ref)
              from (select distinct on (id) id, ref, rating, created_at from mine where rating is not null order by id, rating desc) b
              where rating = (select max(rating) from mine) order by created_at desc limit 1))
$function$;

create or replace function public.profile_page(p_username text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with who as (
    select p.id, p.username, p.display_name, p.bio, p.avatar_url, s.state, p.show_lists or s.state = 'friends' as open
    from public.profiles p, lateral (select public.friend_state((select auth.uid()), p.id) as state) s
    where lower(p.username) = lower(p_username) and (p.profile_public or s.state = 'friends')
  ),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from who join public.logs l on l.user_id = who.id and l.status = 'logged' and l.visibility <> 'private'
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    -- A draft is a thing others can't see yet, so it doesn't count for them either.
    join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and e.status <> 'draft'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from (select entity_id from mine
      union
      select k.entity_id from who join public.log_reach k on k.user_id = who.id and k.linked and k.status = 'logged' and k.visibility <> 'private'
      join public.entities e on e.id = k.entity_id and e.status <> 'draft') x
    join public.containment_closure cc on cc.descendant_id = x.entity_id
  ),
  followed as (
    select l.id, l.name, l.slug, l.icon, l.hue, t.key as category, array_position(pl.lists, l.id) as place, f.position, f.followed_at, s.pin_position, f.whole, coalesce(s.show_total, l.show_total) as show_total, l.owner_id is not distinct from who.id as made, f.way, coalesce(f.way, l.tick_word) as word,
      case when not f.whole then array(select c.part_id from public.list_part_choices c where c.user_id = who.id and c.list_id = l.id and c.shown) end as parts
    from who
    join public.list_follows f on f.user_id = who.id
    left join public.profile_layouts pl on pl.user_id = who.id
    join public.lists l on l.id = f.list_id and l.visibility = 'public'
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.open or f.pin_position is not null
    order by f.pin_position nulls last, f.place nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where (r.entity_id is not null and sh.way is distinct from 'driven' or w.entity_id is not null) and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
      and (sh.whole or exists (select 1 from public.list_member_places mp
                               where mp.list_id = sh.id and mp.entity_id = lm.entity_id and mp.place_id = any (sh.parts)))
    left join reached r on r.entity_id = lm.entity_id
    left join (select y.way, t.entity_id from (select distinct way from shown where way is not null) y cross join lateral public.way_things((select id from who), y.way) t) w
      on w.way = sh.way and w.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    group by sh.id
  )
  select jsonb_build_object(
    'username', who.username, 'name', who.display_name, 'bio', who.bio, 'avatar', who.avatar_url, 'open', who.open, 'state', who.state,
    'place', (
      select jsonb_build_object('city', city.canonical_name, 'country', land.canonical_name, 'code', land.natural_key)
      from public.profile_places x
      left join public.entities city on city.id = x.city_id
      left join public.entities land on land.id = x.country_id
      where x.user_id = who.id and (x.city_id is not null or x.country_id is not null)
        and (x.audience = 'public' or (x.audience = 'friends' and who.state = 'friends'))),
    'friends', (select count(*) from public.friendships f where f.status = 'friends' and who.id in (f.asker, f.asked)),
    'things', (select count(*) from mine),
    -- Only pins on lists that show, so a hidden or private list never gives itself away.
    'pin_order', coalesce((select jsonb_agg(k.pin order by k.nr) from public.profile_layouts pl, unnest(pl.pins) with ordinality k(pin, nr)
      where pl.user_id = who.id and exists (select 1 from followed f where f.id::text = split_part(k.pin, ':', 1))), '[]'::jsonb),
    'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'icon', sh.icon, 'hue', sh.hue, 'word', sh.word, 'pin', sh.pin_position, 'show_total', sh.show_total, 'made', sh.made, 'parts', (select jsonb_agg(e.name order by e.name) from public.part_names e where e.id = any (sh.parts)),
        'own', case when cardinality(sh.parts) = 1 then (select e.own from public.part_names e where e.id = sh.parts[1]) end,
        'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.place nulls last, sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id), '[]'::jsonb))
  from who
$function$;

create or replace function public.my_offline_things(p_max integer DEFAULT 3000)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with follows as materialized (
    select f.list_id, f.whole, f.way, l.name from public.list_follows f join public.lists l on l.id = f.list_id where f.user_id = (select auth.uid())
  ),
  piece as (
    select f.list_id, f.name, f.way, null::bigint as part_id, z.members as n from follows f join public.list_sizes z on z.list_id = f.list_id where f.whole
    union all
    select f.list_id, f.name, f.way, c.part_id, n.members from follows f
    join public.list_part_choices c on c.list_id = f.list_id and c.user_id = (select auth.uid()) and c.shown
    join public.list_place_counts n on n.list_id = c.list_id and n.place_id = c.part_id
    where not f.whole
  ),
  sized as materialized (select p.*, sum(p.n) over (order by p.n, p.list_id, p.part_id nulls first) as upto from piece p where p.n > 0),
  found as materialized (
    select lm.entity_id as id, s.way from sized s join public.list_members lm on lm.list_id = s.list_id and not lm.excluded
      where s.upto <= p_max and s.part_id is null
    union
    select mp.entity_id, s.way from sized s join public.list_member_places mp on mp.list_id = s.list_id and mp.place_id = s.part_id
      where s.upto <= p_max and s.part_id is not null
  ),
  -- A tick there means spotted only when every list it is on says so.
  thing as materialized (select f.id, case when count(*) = count(f.way) then max(f.way) end as way from found f group by f.id),
  way as materialized (select w.way, t.entity_id as id from (select distinct way from follows where way is not null) w cross join lateral public.my_way_things(w.way) t),
  own as materialized (
    select distinct coalesce(m.surviving_id, l.entity_id) as id from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.status = 'logged'
  ),
  reached as materialized (select r.entity_id as id from public.my_reached_entities() r),
  row as (
    select e.id, e.canonical_name, e.entity_type_id as type, e.attributes ->> 'street' as street, e.lat, e.lng,
      t.way, case when t.way is not null then case when w.id is not null then 2 when t.way = 'spotted' and r.id is not null then 1 else 0 end
        when o.id is not null then 2 when r.id is not null then 1 else 0 end as done
    from thing t join public.entities e on e.id = t.id left join own o on o.id = e.id left join reached r on r.id = e.id left join way w on w.id = e.id and w.way = t.way
  )
  select jsonb_build_object(
    'things', coalesce((select jsonb_agg(jsonb_build_array(w.id::text, w.canonical_name, y.key, w.done, round(w.lat::numeric, 3), round(w.lng::numeric, 3), w.street, w.way) order by w.canonical_name, w.id)
      from row w join public.entity_types y on y.id = w.type), '[]'),
    'types', coalesce((select jsonb_object_agg(y.key, jsonb_build_object('repeatable', y.repeatable,
        'rating', exists (select 1 from public.entity_type_log_fields f where f.entity_type_id = y.id and f.field_key = 'rating')))
      from public.entity_types y where y.id in (select type from row)), '{}'),
    'left', coalesce((select jsonb_agg(distinct s.name) from sized s where s.upto > p_max), '[]'))
$function$;

create or replace function public.my_log_things(p_q text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with me as (select (select auth.uid()) as id),
  q as (select public.f_unaccent(trim(coalesce(p_q, ''))) as s),
  mode as (select length(s) >= 2 as typed from q),
  follows as materialized (select f.list_id, f.whole, f.way from public.list_follows f, me where f.user_id = me.id),
  parts as materialized (select c.list_id, c.part_id from public.list_part_choices c, me where c.user_id = me.id and c.shown),
  own as materialized (
    select distinct coalesce(m.surviving_id, l.entity_id) as id from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null, me
    where l.user_id = me.id and l.status = 'logged'
  ),
  words as (select array_agg(x) as w from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1),
  named as materialized (
    select e.id, starts_with(e.name_key, (select s from q)) as prefix, extensions.word_similarity((select s from q), e.name_key)::float8 as score
    from public.entities e, words
    where e.id = any (array(select public.search_candidates((select s from q)) where (select typed from mode))) and e.status = 'active'
      and not exists (select 1 from unnest(words.w) x where strpos(e.name_key, x) = 0
                        and not exists (select 1 from public.entity_aliases a where a.entity_id = e.id and strpos(public.f_unaccent(a.alias), x) > 0))
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  ),
  around as materialized (
    select n.id, n.metres from public.things_near(p_lat, p_lng) n where not (select typed from mode) and p_lat is not null and p_lng is not null
  ),
  hit as materialized (
    select id, prefix, score, false as close from named
    union all
    select c.id, false, c.score, true from public.search_close_candidates((select s from q)) c
      where (select typed from mode) and not exists (select 1 from named)
    union all
    -- What is close by, without what you logged already and what is closed.
    select a.id, false, 0, false from around a
      where a.id not in (select id from own) and not exists (select 1 from public.entities e where e.id = a.id and e.attributes ? 'closed')
  ),
  seen as materialized (
    select h.*, e.geog, e.canonical_name, e.entity_type_id as type, y.key = 'mcdonalds' as branch,
      exists (
        select 1 from public.list_members lm join follows f on f.list_id = lm.list_id
        where lm.entity_id = h.id and not lm.excluded and (f.whole or exists (
          select 1 from parts p join public.list_member_places mp on mp.list_id = p.list_id and mp.place_id = p.part_id
          where p.list_id = lm.list_id and mp.entity_id = h.id))) as mine
    from hit h join public.entities e on e.id = h.id join public.entity_types y on y.id = e.entity_type_id
  ),
  spot as (select case when p_lat between -90 and 90 and p_lng between -180 and 180
    then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography end as g),
  far as (
    select s.*, d.m as metres, row_number() over (partition by s.mine, s.type order by d.m, s.id) as of_type
    from seen s cross join lateral (select extensions.st_distance(s.geog, (select g from spot)) as m) d
  ),
  -- Best name first; between names that fit equally well (branches of McDonald's) the nearest. Close by, one category
  -- doesn't push the others out: after three of it the rest goes first.
  ranked as (
    select s.*, row_number() over (partition by s.mine
      order by (select not typed from mode) and s.of_type > 3, s.prefix desc, round(s.score::numeric, 1) desc, s.metres nulls last, length(s.canonical_name), s.canonical_name, s.id) as nr
    from far s
    -- A street far away (Museum Drive) is not what somebody means, unless branches are all there is.
    where not (s.branch and not s.prefix and coalesce(s.metres, 1e9) > 100000 and exists (select 1 from seen x where not x.branch))
  ),
  top as materialized (select * from ranked where nr <= case when (select typed from mode) then case when mine then 12 else 8 end else 5 end),
  -- What a tick means on the lists you follow with it: spotted only when all of them say so.
  way as materialized (
    select t.id, max(f.way) as way from top t join public.list_members lm on lm.entity_id = t.id and not lm.excluded join follows f on f.list_id = lm.list_id
    where t.mine group by t.id having count(*) = count(f.way)
  ),
  ways as materialized (select w.id, w.way, w.id in (select x.entity_id from public.my_way_things(w.way) x) as own from way w),
  reached as materialized (select r.entity_id from public.my_reached_entities() r),
  out as (
    select t.mine, t.nr, t.close, jsonb_build_object(
      'id', t.id::text, 'name', t.canonical_name, 'slug', e.slug, 'type', y.key, 'street', e.attributes ->> 'street',
      'closed', e.attributes -> 'closed', 'reopens', e.attributes -> 'reopens', 'repeatable', y.repeatable, 'metres', round(t.metres),
      'way', wy.way, 'done', case when wy.way = 'driven' then wy.own else coalesce(wy.own, false) or exists (select 1 from reached r where r.entity_id = t.id) end,
      'logged', coalesce(wy.own, exists (select 1 from own o where o.id = t.id)),
      'country', (select case when jsonb_array_length(c) = 1 then c -> 0 ->> 'code' end from public.thing_countries(t.id) c),
      -- For what you don't follow: the list it is on, Pinpoint's own and the shortest first.
      'list', case when not t.mine then (
        select jsonb_build_object('name', l.name, 'slug', l.slug) from public.list_members lm
        join public.lists l on l.id = lm.list_id left join public.list_sizes z on z.list_id = l.id
        where lm.entity_id = t.id and not lm.excluded and l.derived_from_entity_id is null and (l.is_official or l.visibility = 'public')
        order by l.is_official desc, z.members, l.id limit 1) end) as j
    from top t join public.entities e on e.id = t.id join public.entity_types y on y.id = e.entity_type_id left join ways wy on wy.id = t.id
  )
  select jsonb_build_object(
    'mine', coalesce((select jsonb_agg(j order by nr) from out where mine), '[]'),
    'others', coalesce((select jsonb_agg(j order by nr) from out where not mine and (j -> 'list' <> 'null' or (select typed from mode))), '[]'),
    'lists', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'slug', l.slug, 'icon', l.icon, 'hue', l.hue, 'type', y.key, 'total', z.members) order by s.nr)
      from public.search_lists((select s from q), 6) with ordinality s(id, nr)
      join public.lists l on l.id = s.id join public.list_sizes z on z.list_id = l.id and z.members > 0
      left join public.catalogues c on c.id = l.catalogue_id left join public.entity_types y on y.id = c.entity_type_id
      where (select typed from mode) and l.id not in (select list_id from follows)), '[]'),
    'close', coalesce((select bool_or(close) from out), false))
$function$;

create or replace function public.leave_behind(l lists)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cat int; v_new bigint;
begin
  if not exists (select 1 from public.list_follows where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id)) then return; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class)
    select 'made_' || replace(gen_random_uuid()::text, '-', ''), name, entity_type_id, size_class from public.catalogues where id = l.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, description, kind, visibility, default_order, order_locked, icon, hue, show_total, tick_word, left_at)
    values (v_cat, l.name, public.free_slug(l.name, null), l.description, 'manual', 'private', l.default_order, true, l.icon, l.hue, l.show_total, l.tick_word, now()) returning id into v_new;
  insert into public.list_members (list_id, entity_id, ordinal, rank, pinned, note)
    select v_new, entity_id, ordinal, rank, pinned, note from public.list_members where list_id = l.id and not excluded;
  insert into public.list_themes (list_id, theme_id) select v_new, theme_id from public.list_themes where list_id = l.id;
  insert into public.list_log_fields (list_id, field_key, placement, position)
    select v_new, field_key, placement, position from public.list_log_fields where list_id = l.id;
  update public.profile_layouts x set lists = array_replace(x.lists, l.id, v_new),
      pins = (select array_agg(regexp_replace(k.pin, '^' || l.id || '(:|$)', v_new || '\1') order by k.nr) from unnest(x.pins) with ordinality k(pin, nr))
    where x.user_id <> l.owner_id and x.user_id in (select f.user_id from public.list_follows f where f.list_id = l.id)
      and x.user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  update public.list_follows set list_id = v_new where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  update public.user_list_settings set list_id = v_new where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  update public.list_fact_pins set list_id = v_new where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  update public.list_part_choices set list_id = v_new where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  update public.list_tick_exceptions set list_id = v_new where list_id = l.id and user_id <> l.owner_id and user_id not in (select p.user_id from public.list_people p where p.list_id = l.id);
  perform public.refresh_list(v_new);
end $function$;

create or replace function public.my_copy_list(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := auth.uid(); s public.lists; l public.lists; v_cat int;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from public.lists x where x.id = p_id and (x.visibility <> 'private' or x.owner_id = v_me or x.left_at is not null and public.i_follow(x.id) or x.owner_id is not null and x.taken_down_at is null and public.i_joined(x.id));
  if s.id is null then raise exception 'That list does not exist'; end if;
  if (select count(*) from public.list_members where list_id = p_id and not excluded) > 5000 then raise exception 'This list is too long to make your own'; end if;
  perform pg_advisory_xact_lock(hashtextextended('own list' || v_me::text, 0));
  if (select count(*) from public.lists where owner_id = v_me) >= 200 then raise exception 'You can make up to 200 lists'; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class)
    select 'made_' || replace(gen_random_uuid()::text, '-', ''), 'Made in the app', entity_type_id, 'finite' from public.catalogues where id = s.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, kind, visibility, owner_id, default_order, icon, hue, tick_word, copied_from)
    values (v_cat, s.name, public.free_slug(s.name, null), 'manual', 'private', v_me, s.default_order, s.icon, s.hue, s.tick_word, s.id) returning * into l;
  insert into public.list_members (list_id, entity_id, ordinal, rank, pinned)
    select l.id, entity_id, ordinal, rank, true from public.list_members where list_id = p_id and not excluded;
  perform public.write_list_details(l.id, public.list_own_details(p_id));
  if public.list_category(p_id) = 'other' then
    insert into public.list_themes (list_id, theme_id) select l.id, theme_id from public.list_themes where list_id = p_id;
  end if;
  insert into public.list_follows (user_id, list_id, position)
    select v_me, l.id, coalesce(max(position), -1) + 1 from public.list_follows where user_id = v_me;
  perform public.refresh_list(l.id);
  return jsonb_build_object('id', l.id::text, 'slug', l.slug);
end $function$;

create or replace function public.my_own_list(p_id bigint, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (
    select l.id, case when l.owner_id = auth.uid() then 'maker' else 'adder' end as role
    from public.lists l where l.id = p_id and (l.owner_id = auth.uid() or l.owner_id is not null and l.taken_down_at is null
      and exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = auth.uid() and p.can_add))
  ), m as (
    select lm.rank, lm.ordinal, lm.note, e.id, e.canonical_name, e.name_key, e.created_by, t.key as type_key, a.user_id as added_by
    from me join public.list_members lm on lm.list_id = me.id and not lm.excluded
    join public.entities e on e.id = lm.entity_id join public.entity_types t on t.id = e.entity_type_id
    left join public.list_added a on a.list_id = lm.list_id and a.entity_id = lm.entity_id
  ), hit as (
    select * from m where nullif(trim(p_q), '') is null or strpos(name_key, public.f_unaccent(trim(p_q))) > 0
  ), page as (
    select *, row_number() over (order by rank nulls last, ordinal nulls first, canonical_name, id) as o from hit
    order by o limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('id', l.id::text, 'role', me.role, 'name', l.name, 'slug', l.slug, 'description', l.description, 'default_order', l.default_order,
    'category', public.list_category(l.id), 'themes', public.list_own_themes(l.id), 'details', public.list_own_details(l.id),
    'public', l.visibility <> 'private', 'icon', l.icon, 'hue', l.hue, 'show_total', l.show_total, 'tick_word', l.tick_word, 'taken_down', l.taken_down_at is not null, 'review', l.review_state, 'check_at', public.followers_for_check(),
    'followers', (select count(*) from public.list_follows f where f.list_id = l.id and f.user_id <> l.owner_id),
    'ranked', exists (select 1 from m where rank is not null), 'things', (select count(*) from m), 'found', (select count(*) from hit),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'type', type_key, 'rank', rank, 'note', note, 'moments', public.my_moments(id, type_key),
        'mine', created_by is not null and public.is_my_thing(id), 'off', me.role = 'maker' or added_by is not distinct from auth.uid(),
        'by', case when added_by <> auth.uid() then (select coalesce(nullif(f.display_name, ''), f.username, 'Somebody') from public.profiles f where f.id = added_by) end,
        'countries', case when created_by = auth.uid() then public.entity_country_codes(id) end) order by o), '[]') from page))
  from me join public.lists l on l.id = me.id;
$function$;

create or replace function public.my_save_list(p_id bigint, p_fields jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.lists; v_old jsonb; v_new jsonb; v_type text; v_slug text; v_mine bigint[];
begin
  l := public.own_list(p_id);
  if exists (select 1 from jsonb_object_keys(p_fields) k where k not in ('name', 'description', 'default_order', 'category', 'themes', 'details', 'visibility', 'icon', 'hue', 'show_total', 'tick_word')) then
    raise exception 'Unknown field';
  end if;
  v_type := public.list_category(p_id);
  v_old := jsonb_build_object('name', l.name, 'description', l.description, 'default_order', l.default_order, 'category', v_type,
    'themes', public.list_own_themes(p_id), 'details', public.list_own_details(p_id), 'visibility', l.visibility, 'icon', l.icon, 'hue', l.hue, 'show_total', l.show_total, 'tick_word', l.tick_word);
  if p_fields ? 'description' then p_fields := p_fields || jsonb_build_object('description', nullif(trim(p_fields ->> 'description'), '')); end if;
  if p_fields ? 'name' then p_fields := p_fields || jsonb_build_object('name', trim(p_fields ->> 'name')); end if;
  if p_fields ? 'themes' then p_fields := p_fields || jsonb_build_object('themes', case when jsonb_typeof(p_fields -> 'themes') = 'array' then
    (select jsonb_agg(distinct x order by x) from jsonb_array_elements_text(p_fields -> 'themes') x) end); end if;
  if p_fields ? 'details' then p_fields := p_fields || jsonb_build_object('details', case when jsonb_typeof(p_fields -> 'details') = 'array' then
    (select jsonb_agg(distinct x order by x) from jsonb_array_elements_text(p_fields -> 'details') x) end); end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v_new from jsonb_each(p_fields) where value is distinct from coalesce(v_old -> key, 'null');
  if v_new = '{}' then return l.slug; end if;
  if v_new ? 'name' and length(coalesce(v_new ->> 'name', '')) not between 1 and 120 then raise exception 'Give the list a name'; end if;
  if length(v_new ->> 'description') > 500 then raise exception 'Keep the line about it under 500 letters'; end if;
  if v_new ->> 'default_order' not in ('rank', 'newest', 'oldest', 'az', 'logged', 'stars') then raise exception 'Unknown order'; end if;
  if v_new ? 'visibility' and coalesce(v_new ->> 'visibility', '') not in ('private', 'public') then raise exception 'Pick who sees it'; end if;
  if v_new ->> 'visibility' = 'public' and l.taken_down_at is not null then raise exception 'We took this list out of sight, so only you can see it'; end if;
  if v_new ->> 'visibility' = 'public' and not exists (select 1 from public.list_members where list_id = p_id and not excluded) then
    raise exception 'Add something first. An empty list stays with you'; end if;

  if v_new ? 'category' then
    if not exists (select 1 from public.entity_types where key = v_new ->> 'category' and merged_into_id is null) then raise exception 'Pick a category'; end if;
    update public.catalogues set entity_type_id = (select id from public.entity_types where key = v_new ->> 'category') where id = l.catalogue_id;
    -- What you added yourself for this list moves along.
    update public.entities e set entity_type_id = (select id from public.entity_types where key = public.addable_category(v_new ->> 'category'))
    from public.list_members m, public.entity_types t
    where m.list_id = p_id and m.entity_id = e.id and t.id = e.entity_type_id and t.key = public.addable_category(v_type)
      and e.created_by = auth.uid() and public.is_my_thing(e.id);
  end if;
  if v_new ? 'themes' then
    if exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(v_new -> 'themes') = 'array' then v_new -> 'themes' else '[]' end) x
               where not exists (select 1 from public.themes where key = x)) then raise exception 'Unknown theme'; end if;
    delete from public.list_themes where list_id = p_id;
    insert into public.list_themes (list_id, theme_id)
      select p_id, id from public.themes where jsonb_typeof(v_new -> 'themes') = 'array' and v_new -> 'themes' ? key;
  end if;
  if v_new ? 'details' then perform public.write_list_details(p_id, v_new -> 'details'); end if;
  -- The address follows the name for as long as nobody else can have it.
  v_slug := case when v_new ? 'name' and l.visibility = 'private' and l.review_state = 'none'
      and not exists (select 1 from public.list_follows where list_id = p_id and user_id <> l.owner_id) then public.free_slug(v_new ->> 'name', p_id) else l.slug end;
  update public.lists set
    show_total = case when v_new ? 'show_total' then (v_new ->> 'show_total')::boolean else show_total end,
    icon = case when v_new ? 'icon' then v_new ->> 'icon' else icon end, hue = case when v_new ? 'hue' then v_new ->> 'hue' else hue end,
    tick_word = case when v_new ? 'tick_word' then v_new ->> 'tick_word' else tick_word end,
    name = case when v_new ? 'name' then v_new ->> 'name' else name end, slug = v_slug,
    description = case when v_new ? 'description' then v_new ->> 'description' else description end,
    default_order = case when v_new ? 'default_order' then v_new ->> 'default_order' else default_order end,
    visibility = case when v_new ? 'visibility' then (v_new ->> 'visibility')::public.list_visibility else visibility end
  where id = p_id;
  -- These are in other tables, so the trigger on lists does not see them.
  if v_new ?| array['category', 'themes', 'details'] then perform public.send_back(array[p_id]); end if;
  if v_new ? 'visibility' then
    if v_new ->> 'visibility' = 'private' then perform public.leave_behind(l); end if;
    select array_agg(entity_id) into v_mine from public.list_members where list_id = p_id;
    perform public.settle_added(v_mine);
    perform public.refresh_list(p_id);
    perform public.queue_when_followed(p_id);
  end if;
  if v_new - '{visibility,icon,hue,show_total}'::text[] <> '{}' then
    perform public.note_own_edit(l, 'edit_list', null,
      (select string_agg(replace(key, '_', ' '), ', ' order by key) from jsonb_each(v_new - '{visibility,icon,hue,show_total}'::text[])),
      jsonb_build_object('fields', (select jsonb_object_agg(key, coalesce(v_old -> key, 'null')) from jsonb_each(v_new - '{visibility,icon,hue,show_total}'::text[]))));
  end if;
  return v_slug;
end $function$;

-- With a way, a tick is a row in way_ticks and no log.
drop function public.my_send_log(uuid, bigint, jsonb, timestamptz);

create function public.my_send_log(p_key uuid, p_entity bigint, p_log jsonb DEFAULT NULL::jsonb, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_way text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); was public.sent_logs; had bigint[]; v_log bigint; ans jsonb := '{}';
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_key::text, 0));
  select * into was from public.sent_logs s where s.user_id = me and s.key = p_key;
  if found then return jsonb_build_object('state', case when was.taken_back then 'taken_back' else 'again' end, 'id', was.log_id::text); end if;

  -- The same lock as in my_tick() and my_save_log(), taken before looking at what is there.
  perform pg_advisory_xact_lock(hashtextextended(me::text || p_entity, 0));
  select coalesce(array_agg(l.id), '{}') into had from public.logs l where l.user_id = me and l.entity_id = p_entity;
  if p_way is not null then
    perform public.my_tick_way(p_entity, p_way, true);
    select l.id into v_log from public.logs l where l.user_id = me and l.entity_id = p_entity and l.id <> all (had) limit 1;
    insert into public.sent_logs (user_id, key, log_id, made, way, entity_id) values (me, p_key, v_log, v_log is not null, p_way, p_entity);
    return '{"state": "saved"}';
  elsif p_log is null then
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
end $function$;
revoke execute on function public.my_send_log(uuid, bigint, jsonb, timestamptz, text) from public, anon;
grant execute on function public.my_send_log(uuid, bigint, jsonb, timestamptz, text) to authenticated;

create or replace function public.my_take_back(p_key uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if was.way is not null then
    perform public.my_tick_way(was.entity_id, was.way, false);
    update public.sent_logs s set taken_back = true where s.user_id = me and s.key = p_key;
    return 'taken_back';
  end if;
  if not was.made then return 'kept'; end if;
  delete from public.logs l where l.id = was.log_id and l.user_id = me and l.updated_at <= was.sent_at
    and not exists (select 1 from public.log_photos p where p.log_id = l.id);
  if exists (select 1 from public.logs l where l.id = was.log_id and l.user_id = me) then return 'kept'; end if;
  update public.sent_logs s set taken_back = true where s.user_id = me and s.key = p_key;
  return 'taken_back';
end $function$;

-- The word can be picked for our own lists too, in the back-end, and Explore hands it to the app.
do $$
declare d text; a text; b text; f text;
begin
  for f, a, b in values
    ('public.admin_save_list(bigint,jsonb)', '''follow_mode'', ''follow_parts''', '''follow_mode'', ''tick_word'', ''follow_parts'''),
    ('public.admin_save_list(bigint,jsonb)', 'follow_mode = case when v_changed', 'tick_word = case when v_changed ? ''tick_word'' then v_changed ->> ''tick_word'' else tick_word end,
    follow_mode = case when v_changed'),
    ('public.admin_list(bigint,text,text,integer,integer)', '''description'', l.description,', '''description'', l.description, ''tick_word'', l.tick_word,'),
    ('public.explore_lists()', '''type'', t.key,', '''word'', l.tick_word, ''type'', t.key,')
  loop
    d := pg_get_functiondef(f::regprocedure);
    if strpos(d, a) = 0 then raise exception '% has changed', f; end if;
    execute replace(d, a, b);
  end loop;
end $$;
