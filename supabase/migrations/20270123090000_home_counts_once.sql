-- Home asked for the counts of your lists and for the lines below them apart, and both worked out everything you reached and
-- looked it up on every list. Now that happens once. The lines also look first at what is on your lists, and only then where
-- those things are.

-- The lines below these lists, from what counts on them: the list and the thing stand at the same place in the two arrays.
create function public.lines_from(p_list_ids bigint[], p_lists bigint[], p_things bigint[])
returns table (list_id bigint, part_id bigint, name text, code text, done integer, total integer, fact text, own text)
language sql stable set search_path = '' as $$
  with counts as materialized (
    select x.list_id, x.entity_id from unnest(p_lists, p_things) x(list_id, entity_id) where x.list_id = any (p_list_ids)
  ),
  hit as materialized (
    select pc.list_id, pc.place_id, count(*)::int as n
    from (select distinct c.entity_id from counts c) t
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = t.entity_id offset 0) pc
    where (pc.list_id, pc.entity_id) in (select c.list_id, c.entity_id from counts c)
    group by 1, 2
  ),
  choice as materialized (
    select c.list_id, c.part_id, c.shown from public.list_part_choices c
    where c.user_id = (select auth.uid()) and c.list_id = any (p_list_ids)
  ),
  -- Only lists where something is ticked can get lines by themselves.
  -- First which lists those are, or the question below would be asked again for every place.
  ticked as materialized (select distinct h.list_id from hit h),
  open as materialized (
    select x.list_id, z.members as n from ticked x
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
  ),
  -- What is closed counts only for who has been there. Looked up once per thing, not again for every line.
  shut as materialized (
    select m.list_id, m.place_id, count(*)::int as n
    from (select x.list_id, x.entity_id from public.list_closed x where x.list_id in (select l.list_id from line l) and (x.always or public.is_closed(x.says))
          and (x.list_id, x.entity_id) not in (select t.list_id, t.entity_id from counts t)) x
    cross join lateral (select y.list_id, y.place_id from public.list_member_places y where y.entity_id = x.entity_id and y.list_id = x.list_id offset 0) m
    group by 1, 2
  )
  select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members + public.my_waiting_in(l.list_id, l.part_id)
    - coalesce(s.n, 0), e.fact, e.own
  from line l
  cross join lateral (select x.members from public.list_place_counts x where x.list_id = l.list_id and x.place_id = l.part_id offset 0) c
  cross join lateral (select x.name, x.code, x.fact, x.own from public.part_names x where x.id = l.part_id offset 0) e
  left join hit h on h.list_id = l.list_id and h.place_id = l.part_id
  left join shut s on s.list_id = l.list_id and s.place_id = l.part_id
  order by l.list_id, coalesce(h.n, 0) desc, e.name
$$;

-- What of yours counts on these lists: reached, or in the way you track there, and not unticked on that list.
create function public.my_counting_on(p_list_ids bigint[]) returns table (list_id bigint, entity_id bigint)
language sql stable rows 500 set search_path = '' as $$
  with ways as materialized (
    select f.list_id from public.list_follows f where f.user_id = (select auth.uid()) and f.way is not null and f.list_id = any (p_list_ids)
  ),
  mine as materialized (
    select lm.list_id, r.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id from public.list_members m where m.entity_id = r.entity_id and not m.excluded offset 0) lm
    where lm.list_id = any (p_list_ids) and lm.list_id not in (select w.list_id from ways w)
    union all
    select h.list_id, h.entity_id from public.my_way_hits(array(select w.list_id from ways w)) h
  )
  select m.list_id, m.entity_id from mine m
  where (m.list_id, m.entity_id) not in (select x.list_id, x.entity_id from public.list_tick_exceptions x where x.user_id = (select auth.uid()))
$$;

create or replace function public.my_list_lines(p_list_ids bigint[])
returns table (list_id bigint, part_id bigint, name text, code text, done integer, total integer, fact text, own text)
language sql stable set search_path = '' as $$
  with c as materialized (select array_agg(x.list_id) as lists, array_agg(x.entity_id) as things from public.my_counting_on(p_list_ids) x)
  select l.* from c cross join lateral public.lines_from(p_list_ids, c.lists, c.things) l
$$;

-- Everything Home counts, in one answer: per list you follow its count, and the lines below it.
create function public.my_home_numbers() returns jsonb
language sql stable set search_path = '' as $$
  with f as materialized (select x.list_id, x.whole from public.list_follows x where x.user_id = (select auth.uid())),
  ids as materialized (select array(select f.list_id from f) as all_ids),
  c as materialized (select x.list_id, x.entity_id from ids cross join lateral public.my_counting_on(ids.all_ids) x),
  -- What is closed counts only for who has been there.
  shut as materialized (
    select x.list_id, x.entity_id from public.list_closed x
    where x.list_id in (select f.list_id from f) and (x.always or public.is_closed(x.says)) and (x.list_id, x.entity_id) not in (select c.list_id, c.entity_id from c)
  ),
  whole as (
    select z.list_id, coalesce(h.n, 0) as done, z.members - coalesce(s.n, 0) + (select count(*)::int from public.list_waiting w where w.list_id = z.list_id) as total
    from f join public.list_sizes z on z.list_id = f.list_id
    left join (select c.list_id, count(*)::int as n from c group by 1) h on h.list_id = f.list_id
    left join (select x.list_id, count(*)::int as n from shut x group by 1) s on s.list_id = f.list_id
    where f.whole and z.members > 0
  ),
  part as materialized (
    select p.list_id, p.part_id from public.list_part_choices p join f on f.list_id = p.list_id and not f.whole
    where p.user_id = (select auth.uid()) and p.shown
  ),
  -- One part has its size ready; only several have to be read together.
  size as (
    select p.list_id, case when count(*) = 1 then min(p.part_id) end as only_part, case when count(*) = 1 then (select x.members + public.my_waiting_in(x.list_id, x.place_id) from public.list_place_counts x where x.list_id = p.list_id and x.place_id = min(p.part_id))
      else (select count(distinct m.entity_id)::int from public.list_member_places m join public.list_members lm on lm.list_id = m.list_id and lm.entity_id = m.entity_id and not lm.excluded
            where m.list_id = p.list_id and m.place_id = any (array_agg(p.part_id))) end as members
    from part p group by p.list_id
  ),
  -- In the parts you follow: what counts, and what is closed.
  inside as (
    select x.list_id, count(*) filter (where x.mine)::int as done, count(*) filter (where not x.mine)::int as shut
    from (select c.list_id, c.entity_id, true as mine from c union all select s.list_id, s.entity_id, false from shut s) x
    where x.list_id in (select p.list_id from part p)
      and exists (select 1 from public.list_member_places m where m.entity_id = x.entity_id and m.list_id = x.list_id
                  and (m.list_id, m.place_id) in (select p.list_id, p.part_id from part p) offset 0)
    group by 1
  ),
  counted as (
    select w.list_id, 0::bigint as part_id, w.done, w.total from whole w
    union all
    select s.list_id, s.only_part, coalesce(i.done, 0), s.members - coalesce(i.shut, 0) from size s left join inside i on i.list_id = s.list_id where s.members > 0
  )
  select jsonb_build_object(
    -- settled, holds and year: as in my_followed_progress().
    'counts', coalesce((select jsonb_agg(jsonb_build_object('list_id', x.list_id, 'done', x.done, 'total', x.total, 'settled', b.list_id is not null and cardinality(b.things) >= x.total,
        'holds', b.list_id is not null and x.done < x.total and not exists (
          -- As my_badge_holds() says it, from what is counted already.
          select 1 from unnest(b.things) t(id) where (x.list_id, t.id) not in (select c.list_id, c.entity_id from c)
            and exists (select 1 from public.list_members m where m.list_id = x.list_id and m.entity_id = t.id and not m.excluded offset 0)), 'year', b.year))
      from counted x left join public.finished_lists b on b.user_id = (select auth.uid()) and b.list_id = x.list_id and b.part_id = x.part_id), '[]'),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.list_id, l.done desc, l.name)
      from (select array_agg(c.list_id) as lists, array_agg(c.entity_id) as things from c) a, ids
      cross join lateral public.lines_from(ids.all_ids, a.lists, a.things) l), '[]'))
$$;
revoke all on function public.lines_from(bigint[], bigint[], bigint[]), public.my_counting_on(bigint[]), public.my_home_numbers() from public, anon, authenticated;
grant execute on function public.lines_from(bigint[], bigint[], bigint[]), public.my_counting_on(bigint[]) to anon, authenticated;
grant execute on function public.my_home_numbers() to authenticated;

-- Ticks and the back-end are timed on the phone too. Of a tick: from the tap until the server has it.
alter table public.health_pace drop constraint if exists health_pace_area_check,
  add constraint health_pace_area_check check (area in ('open', 'home', 'explore', 'list', 'thing', 'profile', 'rest', 'tick', 'admin'));
create or replace function public.note_pace(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 40 then return; end if;
  if (select coalesce(sum(n), 0) from public.health_pace where day = current_date) >= 20000 then return; end if;
  delete from public.health_pace where day < current_date - 90;
  insert into public.health_pace as h (area, what, under, n)
  select x.area, x.what, x.under, count(*) from (
    select r ->> 0 as area, w.what,
      (select min(s) from unnest(array[100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 60000]) s where s > (r ->> w.i)::numeric) as under
    from jsonb_array_elements(p) r cross join (values ('shown', 1), ('ready', 2)) w(what, i)
    -- A case, because the order of what stands between "and" isn't certain.
    where case when jsonb_typeof(r) <> 'array' or jsonb_typeof(r -> 1) is distinct from 'number' or jsonb_typeof(r -> w.i) is distinct from 'number' then false
      else r ->> 0 in ('open', 'home', 'explore', 'list', 'thing', 'profile', 'rest', 'tick', 'admin') and (r ->> w.i)::numeric between 0 and 59999 end) x
  group by 1, 2, 3 order by 1, 2, 3
  on conflict (day, area, what, under) do update set n = h.n + excluded.n;
end $$;
