-- Four questions about places that grew with the whole catalogue, tested on a copy with a million extra things and 5,000
-- extra lists: the search for parts of lists read every place count of every list (2.5 million blocks), the pills of a list
-- with 300,000 things took a minute, the city somebody is in read all counts, and the lines on Home all members. Now each
-- starts from the few places it is about. The answers are the same.

-- From a place to the lists that have it, largest first. (The primary key goes from the list to the place.)
create index list_place_counts_place on public.list_place_counts (place_id, members desc) include (list_id);

-- The places one of these words is in. Definer because the row rule on entities keeps LIKE from using an index; it gives ids
-- of active places only. plpgsql with a plan of its own per word: a rare word is found by its letters, a very short one by
-- going through the places.
create function public.search_places(p_words text[]) returns setof bigint
language plpgsql stable security definer set search_path to '' set plan_cache_mode to 'force_custom_plan' rows 200
as $$
declare
  word text;
  types integer[] := array(select t.id from public.entity_types t where t.key in ('continent', 'country', 'territory', 'city'));
begin
  foreach word in array p_words[1:12] loop
    word := replace(word, '\', '\\');
    return query select e.id from public.entities e
      where e.status = 'active' and e.entity_type_id = any (types) and public.f_unaccent(e.canonical_name) like '%' || word || '%';
    return query select e.id from public.entity_aliases a join public.entities e on e.id = a.entity_id
      where public.f_unaccent(a.alias) like word || '%' and e.status = 'active' and e.entity_type_id = any (types);
  end loop;
end $$;
revoke execute on function public.search_places(text[]) from public;
grant execute on function public.search_places(text[]) to anon, authenticated, service_role;

create or replace function public.search_list_parts(p_q text, p_limit integer default 6)
returns table(list_id bigint, part_id bigint, name text, part_type text, code text, members integer)
language sql stable set search_path to ''
as $$
  with w as materialized (
    select replace(replace(x, '%', ''), '_', '') as word from regexp_split_to_table(public.f_unaccent(trim(p_q)), '\s+') x
    where length(trim(p_q)) >= 2 and x not in ('', 'in', 'the', 'of') and x !~ '^[%_]+$'
  ),
  place as materialized (
    select e.id, e.canonical_name, e.natural_key, t.key as type_key,
           array(select w.word from w where e.name_key like '%' || w.word || '%'
                    or exists (select 1 from public.entity_aliases a
                               where a.entity_id = e.id and public.f_unaccent(a.alias) like w.word || '%')) as hits
    from (select distinct x as id from public.search_places(array(select w.word from w)) x) s
    -- offset 0: looks up the few places found, instead of reading all of them.
    cross join lateral (select x.id, x.canonical_name, x.natural_key, x.name_key, x.entity_type_id from public.entities x where x.id = s.id offset 0) e
    join public.entity_types t on t.id = e.entity_type_id
  ),
  found as materialized (
    select l.id as list_id, l.name as list_name, p.id as part_id, p.canonical_name, p.type_key, p.natural_key, p.hits, c.members
    from place p
    cross join lateral (select x.list_id, x.members from public.list_place_counts x where x.place_id = p.id and x.members >= 10 offset 0) c
    join public.lists l on l.id = c.list_id and l.is_official and l.derived_from_entity_id is null
    where cardinality(p.hits) > 0
      and not exists (select 1 from w where w.word <> all (p.hits) and public.f_unaccent(l.name) not like '%' || w.word || '%')
  )
  -- A part that is the whole list is no part. Each list is counted once.
  select f.list_id, f.part_id, f.canonical_name, f.type_key,
         case when f.type_key in ('country', 'territory') then f.natural_key end, f.members
  from found f
  cross join lateral (select 1 from public.list_sizes z where z.list_id = f.list_id and f.members < z.members offset 0) z
  order by lower(f.canonical_name) = lower(trim(p_q)) desc, cardinality(f.hits) desc, f.members desc, f.list_name, f.canonical_name
  limit least(greatest(p_limit, 1), 20)
$$;

create or replace function public.my_part_pills(p_list bigint, p_city bigint default null)
returns table(entity_id bigint, name text, part_type text, members integer)
language sql stable set search_path to ''
as $$
  with hit as materialized (
    select pc.place_id, count(distinct pc.entity_id) as n
    from public.my_reached_entities() r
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
    where t.key in ('continent', 'country', 'territory')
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
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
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
    order by cc.depth limit 1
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
$$;

create or replace function public.my_list_lines(p_list_ids bigint[])
returns table(list_id bigint, part_id bigint, name text, code text, done integer, total integer)
language sql stable set search_path to ''
as $$
  with mine as materialized (
    select pc.list_id, pc.place_id, pc.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) pc
    where pc.list_id = any (p_list_ids)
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
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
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
  select l.list_id, l.part_id, e.canonical_name,
         case when t.key in ('country', 'territory') then e.natural_key end, coalesce(h.n, 0), c.members
  from line l
  cross join lateral (select x.members from public.list_place_counts x where x.list_id = l.list_id and x.place_id = l.part_id offset 0) c
  cross join lateral (select x.canonical_name, x.natural_key, x.entity_type_id from public.entities x where x.id = l.part_id offset 0) e
  join public.entity_types t on t.id = e.entity_type_id
  left join hit h on h.list_id = l.list_id and h.place_id = l.part_id
  order by l.list_id, coalesce(h.n, 0) desc, e.canonical_name
$$;
