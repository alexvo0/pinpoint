set lock_timeout = '8s';
-- People follow a whole list; Home shows a few of its parts (a continent, country or city) as smaller lines below it
-- (Alex, 22 Dec 2026). They are picked for you, and you can add or take off any: only those choices are stored.
create table public.list_part_choices (
  user_id uuid not null references public.profiles(id) on delete cascade,
  list_id bigint not null references public.lists(id) on delete cascade,
  part_id bigint not null references public.entities(id) on delete cascade,
  shown boolean not null,
  chosen_at timestamptz not null default now(),
  primary key (user_id, list_id, part_id)
);
comment on table public.list_part_choices is 'Parts of a list somebody added to (shown) or took off (not shown) their Home. Without a row, my_list_lines() decides.';
create index list_part_choices_list_idx on public.list_part_choices (list_id);
create index list_part_choices_part_idx on public.list_part_choices (part_id);
alter table public.list_part_choices enable row level security;
create policy "own part choices" on public.list_part_choices for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.list_place_counts c where c.list_id = list_part_choices.list_id and c.place_id = list_part_choices.part_id));
revoke all on public.list_part_choices from anon, authenticated;
grant select, insert, update, delete on public.list_part_choices to authenticated;

-- Until now a chosen part replaced the count of the whole list. On a followed list it becomes a line below it.
-- On other lists it was only a way of looking, which now lives in the address.
insert into public.list_part_choices (user_id, list_id, part_id, shown)
select s.user_id, s.list_id, s.part_id, true
from public.user_list_settings s
join public.list_follows f on f.user_id = s.user_id and f.list_id = s.list_id
where s.part_id is not null
on conflict do nothing;
update public.user_list_settings set part_id = null where part_id is not null;
-- profile_page() still reads it, so nothing may fill it again: a profile must count whole lists, like Home.
alter table public.user_list_settings add constraint user_list_settings_part_unused check (part_id is null);
comment on column public.user_list_settings.part_id is 'Not used any more: see list_part_choices.';

-- The count of a list is always the whole list now. The name stays, because the app calls it.
create or replace function public.my_lists_progress_in_parts(p_list_ids bigint[])
returns table(list_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  with r as (select entity_id from public.my_reached_entities())
  select lm.list_id,
         count(distinct lm.entity_id) filter (where r.entity_id is not null and x.entity_id is null)::int,
         count(distinct lm.entity_id)::int
  from public.list_members lm
  left join r on r.entity_id = lm.entity_id
  left join public.list_tick_exceptions x
    on x.user_id = (select auth.uid()) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
  where lm.list_id = any(p_list_ids) and not lm.excluded
  group by lm.list_id
$$;

-- My progress on parts that search found: the two arrays go together, pair by pair.
-- Starts from what the person reached, so a part of 10,000 things costs no more than one of 10.
create or replace function public.my_parts_progress(p_list_ids bigint[], p_part_ids bigint[])
returns table(list_id bigint, part_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  with want as materialized (
    select distinct u.list_id, u.part_id from unnest(p_list_ids, p_part_ids) as u(list_id, part_id)
    where u.list_id is not null and u.part_id is not null
  ),
  -- Kept apart so that the planner looks places up per thing reached, and never reads a whole part.
  mine as materialized (
    select pc.list_id, pc.place_id, pc.entity_id
    from public.my_reached_entities() r
    join public.list_member_places pc on pc.entity_id = r.entity_id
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
$$;
revoke execute on function public.my_parts_progress(bigint[], bigint[]) from public;
grant execute on function public.my_parts_progress(bigint[], bigint[]) to anon, authenticated;

-- The part asked for and the places it sits in, as far as the list has them: Amsterdam, Netherlands, Europe.
-- Nothing comes back when the list has no such part.
create or replace function public.list_part_trail(p_list_id bigint, p_part_id bigint)
returns table(entity_id bigint, name text, part_type text, members integer, code text)
language sql stable set search_path to ''
as $$
  select e.id, e.canonical_name, t.key, c.members,
         case when t.key in ('country', 'territory') then e.natural_key end
  from public.list_place_counts c
  join public.entities e on e.id = c.place_id
  join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
  where c.list_id = p_list_id
    and exists (select 1 from public.list_place_counts own where own.list_id = p_list_id and own.place_id = p_part_id)
    and (e.id = p_part_id or exists (
      select 1 from public.containment_closure cc
      where cc.descendant_id = p_part_id and cc.ancestor_id = e.id and cc.kind = 'geographic'))
$$;
revoke execute on function public.list_part_trail(bigint, bigint) from public;
grant execute on function public.list_part_trail(bigint, bigint) to anon, authenticated;

-- The cities of one country that are big enough for a chip: the third row of chips.
create or replace function public.list_city_parts(p_list_id bigint, p_country bigint)
returns table(entity_id bigint, name text, members integer)
language sql stable set search_path to ''
as $$
  select c.place_id, e.canonical_name, c.members
  from public.list_place_counts c
  join public.entities e on e.id = c.place_id
  join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
  where c.list_id = p_list_id and c.members >= 10
    and exists (select 1 from public.containment_closure cc
                where cc.descendant_id = c.place_id and cc.ancestor_id = p_country and cc.kind = 'geographic')
  order by c.members desc, e.canonical_name
  limit 40
$$;
revoke execute on function public.list_city_parts(bigint, bigint) from public;
grant execute on function public.list_city_parts(bigint, bigint) to anon, authenticated;

-- Parts found by name: "mcdonalds netherlands", or only "netherlands" for that part of every list.
-- Each word must be in the place (or another name of it) or in the list's name, and at least one in the place.
create or replace function public.search_list_parts(p_q text, p_limit integer default 6)
returns table(list_id bigint, part_id bigint, name text, part_type text, code text, members integer)
language sql stable set search_path to ''
as $$
  with w as (
    select x as word from regexp_split_to_table(public.f_unaccent(trim(p_q)), '\s+') x
    where length(trim(p_q)) >= 2 and x not in ('', 'in', 'the', 'of') and x !~ '^[%_]+$'
  ),
  place as (
    select e.id, e.canonical_name, e.natural_key, t.key as type_key,
           array(select w.word from w where e.name_key like '%' || replace(replace(w.word, '%', ''), '_', '') || '%'
                    or exists (select 1 from public.entity_aliases a
                               where a.entity_id = e.id and public.f_unaccent(a.alias) like replace(replace(w.word, '%', ''), '_', '') || '%')) as hits
    from public.entities e
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
    where e.id in (select c.place_id from public.list_place_counts c where c.members >= 10)
  ),
  found as materialized (
    select l.id as list_id, l.name as list_name, p.id as part_id, p.canonical_name, p.type_key, p.natural_key, p.hits, c.members
    from place p
    join public.list_place_counts c on c.place_id = p.id and c.members >= 10
    join public.lists l on l.id = c.list_id and l.is_official and l.derived_from_entity_id is null
    where cardinality(p.hits) > 0
      and not exists (select 1 from w where w.word <> all (p.hits)
                        and public.f_unaccent(l.name) not like '%' || replace(replace(w.word, '%', ''), '_', '') || '%')
  ),
  -- A part that is the whole list is no part. Each list is counted once.
  size as materialized (
    select f.list_id, (select count(*) from public.list_members lm where lm.list_id = f.list_id and not lm.excluded) as n
    from (select distinct found.list_id from found) f
  )
  select f.list_id, f.part_id, f.canonical_name, f.type_key,
         case when f.type_key in ('country', 'territory') then f.natural_key end, f.members
  from found f join size z on z.list_id = f.list_id and f.members < z.n
  order by lower(f.canonical_name) = lower(trim(p_q)) desc, cardinality(f.hits) desc, f.members desc, f.list_name, f.canonical_name
  limit least(greatest(p_limit, 1), 20)
$$;
revoke execute on function public.search_list_parts(text, integer) from public;
grant execute on function public.search_list_parts(text, integer) to anon, authenticated;

-- The lines below my lists on Home: every part I added, and up to three places where I ticked most.
-- A place is picked by itself from 10 things. Of a place and a place inside it with the same ticks, the inner one
-- says more (Amsterdam, not the Netherlands), and a continent only comes in when nothing smaller does.
create or replace function public.my_list_lines(p_list_ids bigint[])
returns table(list_id bigint, part_id bigint, name text, code text, done integer, total integer)
language sql stable set search_path to ''
as $$
  with mine as materialized (
    select pc.list_id, pc.place_id, pc.entity_id
    from public.my_reached_entities() r
    join public.list_member_places pc on pc.entity_id = r.entity_id
  ),
  hit as materialized (
    select m.list_id, m.place_id, count(distinct m.entity_id)::int as n
    from mine m
    join public.list_members lm on lm.list_id = m.list_id and lm.entity_id = m.entity_id and not lm.excluded
    where m.list_id = any(p_list_ids)
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = m.list_id and x.entity_id = m.entity_id)
    group by 1, 2
  ),
  choice as materialized (
    select c.list_id, c.part_id, c.shown from public.list_part_choices c
    where c.user_id = (select auth.uid()) and c.list_id = any(p_list_ids)
  ),
  cand as materialized (
    select h.list_id, h.place_id, h.n, t.key as type_key, c.members
    from hit h
    join public.list_place_counts c on c.list_id = h.list_id and c.place_id = h.place_id and c.members >= 10
    join public.entities e on e.id = h.place_id
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
    -- A place that holds the whole list is no part of it. This stops at the first thing elsewhere, so it is quick on long lists.
    where exists (select 1 from public.list_members lm where lm.list_id = h.list_id and not lm.excluded
                  and not exists (select 1 from public.list_member_places p
                                  where p.list_id = h.list_id and p.place_id = h.place_id and p.entity_id = lm.entity_id))
  ),
  auto as (
    select a.list_id, a.place_id,
           row_number() over (partition by a.list_id order by a.n desc, a.n::float / a.members desc, a.place_id) as nr
    from cand a
    where not exists (select 1 from choice c where c.list_id = a.list_id and c.part_id = a.place_id)
      and not exists (select 1 from cand b
                      join public.containment_closure cc on cc.descendant_id = b.place_id and cc.ancestor_id = a.place_id
                        and cc.kind = 'geographic' and cc.depth > 0
                      where b.list_id = a.list_id and b.n = a.n)
      and (a.type_key <> 'continent' or not exists (select 1 from cand b where b.list_id = a.list_id and b.type_key <> 'continent'))
  ),
  line as (
    select c.list_id, c.part_id from choice c where c.shown
    union
    select a.list_id, a.place_id from auto a where a.nr <= 3
  )
  select l.list_id, l.part_id, e.canonical_name,
         case when t.key in ('country', 'territory') then e.natural_key end, coalesce(h.n, 0), c.members
  from line l
  join public.list_place_counts c on c.list_id = l.list_id and c.place_id = l.part_id
  join public.entities e on e.id = l.part_id
  join public.entity_types t on t.id = e.entity_type_id
  left join hit h on h.list_id = l.list_id and h.place_id = l.part_id
  order by l.list_id, coalesce(h.n, 0) desc, e.canonical_name
$$;
revoke execute on function public.my_list_lines(bigint[]) from public, anon;
grant execute on function public.my_list_lines(bigint[]) to authenticated;
