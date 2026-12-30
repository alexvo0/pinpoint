-- Finishing a list (Alex, 30 Dec 2026). A finished list keeps its badge when something is added to it later, and what closed
-- for good or for a while counts only for who has been there.
create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── What is closed on which list ────────────────────────────────────────────────────────────
/* A copy, so that counting a list never reads the things on it. A row is there for everything with a closing date, also one
   that is still to come: is_closed() decides, unless it is closed whatever the day is (always). */
create table public.list_closed (
  list_id bigint not null references public.lists (id) on delete cascade,
  entity_id bigint not null references public.entities (id) on delete cascade,
  says jsonb not null,
  always boolean not null,
  primary key (list_id, entity_id)
);
create index list_closed_entity_idx on public.list_closed (entity_id);
alter table public.list_closed enable row level security;
create policy "closed follows its list" on public.list_closed for select to anon, authenticated using (list_id in (select l.id from public.lists l));
revoke all on public.list_closed from public, anon, authenticated;
grant select on public.list_closed to anon, authenticated;
comment on table public.list_closed is 'Copy of what is closed on each list, kept by triggers. Never write to it by hand.';

create function public.keep_list_closed(p_lists bigint[], p_things bigint[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.list_closed c using unnest(p_lists, p_things) x(list_id, entity_id)
    where c.list_id = x.list_id and c.entity_id = x.entity_id
      and not exists (select 1 from public.list_members m join public.entities e on e.id = m.entity_id
        where m.list_id = c.list_id and m.entity_id = c.entity_id and not m.excluded and trim(coalesce(e.attributes ->> 'closed', '')) <> '');
  insert into public.list_closed as c (list_id, entity_id, says, always)
    select distinct m.list_id, m.entity_id, s.says, public.is_closed(s.says) and coalesce(s.says ->> 'reopens', '') !~ '^\s*\d{4}-\d{2}-\d{2}\s*$'
    from unnest(p_lists, p_things) x(list_id, entity_id)
    join public.list_members m on m.list_id = x.list_id and m.entity_id = x.entity_id and not m.excluded
    join public.entities e on e.id = m.entity_id and trim(coalesce(e.attributes ->> 'closed', '')) <> ''
    cross join lateral (select jsonb_strip_nulls(jsonb_build_object('closed', e.attributes -> 'closed', 'reopens', e.attributes -> 'reopens')) as says) s
    on conflict (list_id, entity_id) do update set says = excluded.says, always = excluded.always
      where (c.says, c.always) is distinct from (excluded.says, excluded.always);
$$;
create function public.closed_members_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare l bigint[]; t bigint[];
begin
  -- Only what is closed, or was: a load brings thousands of rows at once.
  select array_agg(c.list_id), array_agg(c.entity_id) into l, t from changed c
    where exists (select 1 from public.entities e where e.id = c.entity_id and e.attributes ? 'closed' offset 0)
      or exists (select 1 from public.list_closed x where x.list_id = c.list_id and x.entity_id = c.entity_id offset 0);
  if l is not null then perform public.keep_list_closed(l, t); end if;
  return null;
end $$;
create trigger list_closed_added after insert on public.list_members referencing new table as changed for each statement execute function public.closed_members_changed();
create trigger list_closed_removed after delete on public.list_members referencing old table as changed for each statement execute function public.closed_members_changed();
create trigger list_closed_updated after update on public.list_members referencing new table as changed for each statement
  when (coalesce(current_setting('pinpoint.copying', true), '') <> 'on') execute function public.closed_members_changed();
create function public.closed_thing_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare l bigint[];
begin
  l := array(select m.list_id from public.list_members m where m.entity_id = new.id);
  if cardinality(l) > 0 then perform public.keep_list_closed(l, array_fill(new.id, array[cardinality(l)])); end if;
  return null;
end $$;
create trigger entities_list_closed after update of attributes on public.entities for each row
  when ((old.attributes -> 'closed', old.attributes -> 'reopens') is distinct from (new.attributes -> 'closed', new.attributes -> 'reopens'))
  execute function public.closed_thing_changed();
select public.keep_list_closed(array_agg(m.list_id), array_agg(m.entity_id))
  from public.entities e join public.list_members m on m.entity_id = e.id where e.attributes ? 'closed';

-- ── Finished lists ──────────────────────────────────────────────────────────────────────────
alter table public.lists add column yearly boolean not null default false;
comment on column public.lists.yearly is 'Something is added every year (the winners of a prize): a finished one says up to which year.';
update public.lists set yearly = true, show_total = coalesce(show_total, true)
  where owner_id is null and slug in ('best-picture-winners', 'booker-prize-winners', 'womens-prize-for-fiction-winners', 'pulitzer-prize-for-fiction-winners',
    'international-booker-prize-winners', 'european-capitals-of-culture', 'eu-architecture-prize-winners', 'european-museum-of-the-year-winners',
    'olivier-best-new-play-winners', 'stirling-prize-buildings', 'the-world-s-50-best-restaurants');

/* One row per list somebody finished, and per part followed by itself. It holds what they had then, so the badge stays for
   as long as they still have all of that, whatever is added. It stays when they untick something: the badge is away until
   they tick it again, and nobody is told twice. */
create table public.finished_lists (
  user_id uuid not null references auth.users (id) on delete cascade,
  list_id bigint not null references public.lists (id) on delete cascade,
  /** 0: the whole list. */
  part_id bigint not null default 0,
  at timestamptz not null default now(),
  things bigint[] not null,
  /** Closed at that moment and not done, so when one opens again the list can say so. */
  closed bigint[] not null default '{}',
  /** Up to which year, on a list with new ones every year. */
  year int,
  primary key (user_id, list_id, part_id)
);
create index finished_lists_list_idx on public.finished_lists (list_id);
alter table public.finished_lists enable row level security;
create policy "own finished lists" on public.finished_lists for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.finished_lists from public, anon, authenticated;
grant select on public.finished_lists to authenticated;

select pg_temp.put_in('public.list_tables()', 'list_tick_exceptions,', 'list_tick_exceptions,finished_lists,');
select pg_temp.put_in('public.leave_behind(public.lists, boolean)', '  perform public.refresh_list(v_new);',
  '  update public.finished_lists set list_id = v_new where list_id = l.id and user_id = any (v_who);
  perform public.refresh_list(v_new);');

/* Do you still have everything you finished this list with? Only asked when something is open on it. */
create function public.my_badge_holds(p_list bigint, p_part bigint default 0) returns boolean
language sql stable set search_path = '' as $$
  with b as materialized (select x.things from public.finished_lists x where x.user_id = (select auth.uid()) and x.list_id = p_list and x.part_id = p_part),
  r as materialized (select entity_id from public.my_reached_for(p_list))
  select exists (select 1 from b) and not exists (
    select 1 from b, unnest(b.things) t(id)
    where exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = t.id and not m.excluded offset 0)
      and (t.id not in (select r.entity_id from r)
        or exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = t.id offset 0)))
$$;

-- ── Counting ────────────────────────────────────────────────────────────────────────────────
create or replace function public.my_lists_progress_in_parts(p_list_ids bigint[]) returns table (list_id bigint, done int, total int)
language sql stable set search_path = '' as $$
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
  ticked as materialized (
    select m.list_id, m.entity_id from mine m
    where m.list_id = any (p_list_ids)
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = m.list_id and x.entity_id = m.entity_id)
  ),
  hit as (select t.list_id, count(*)::int as n from ticked t group by t.list_id),
  -- What is closed counts only for who has been there.
  shut as (
    select c.list_id, count(*)::int as n from public.list_closed c
    where c.list_id = any (p_list_ids) and (c.always or public.is_closed(c.says)) and (c.list_id, c.entity_id) not in (select t.list_id, t.entity_id from ticked t)
    group by c.list_id
  )
  select z.list_id, coalesce(h.n, 0), z.members - coalesce(s.n, 0) + (select count(*)::int from public.list_waiting w where w.list_id = z.list_id)
  from public.list_sizes z
  left join hit h on h.list_id = z.list_id
  left join shut s on s.list_id = z.list_id
  where z.list_id = any (p_list_ids) and z.members > 0
$$;

/* settled: it was finished with as many things, and that is written down. holds: something came after, and they still have all they had then.
   year: up to which year. */
drop function public.my_followed_progress();
create function public.my_followed_progress() returns table (list_id bigint, done int, total int, settled boolean, holds boolean, year int)
language sql stable set search_path = '' as $$
  with f as materialized (select x.list_id, x.whole, x.way from public.list_follows x where x.user_id = (select auth.uid())),
  ways as materialized (select f.list_id from f where f.way is not null and not f.whole),
  part as materialized (
    select c.list_id, c.part_id from public.list_part_choices c join f on f.list_id = c.list_id and not f.whole
    where c.user_id = (select auth.uid()) and c.shown
  ),
  ticked as materialized (
    select distinct p.list_id, pc.entity_id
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
  ),
  hit as (select t.list_id, count(*)::int as n from ticked t group by 1),
  shut as (
    select c.list_id, count(*)::int as n from public.list_closed c
    where c.list_id in (select p.list_id from part p) and (c.always or public.is_closed(c.says))
      and (c.list_id, c.entity_id) not in (select t.list_id, t.entity_id from ticked t)
      and exists (select 1 from public.list_member_places m join part p on p.list_id = m.list_id and p.part_id = m.place_id where m.list_id = c.list_id and m.entity_id = c.entity_id offset 0)
    group by 1
  ),
  -- One part has its size ready; only several have to be read together.
  size as (
    select p.list_id, case when count(*) = 1 then min(p.part_id) end as only_part, case when count(*) = 1 then (select c.members + public.my_waiting_in(c.list_id, c.place_id) from public.list_place_counts c where c.list_id = p.list_id and c.place_id = min(p.part_id))
      else (select count(distinct m.entity_id)::int from public.list_member_places m join public.list_members lm on lm.list_id = m.list_id and lm.entity_id = m.entity_id and not lm.excluded
            where m.list_id = p.list_id and m.place_id = any (array_agg(p.part_id))) end as members
    from part p group by p.list_id
  ),
  counted as (
    select p.list_id, 0::bigint as part_id, p.done, p.total from public.my_lists_progress_in_parts(array(select f.list_id from f where f.whole)) p
    union all
    select s.list_id, s.only_part, coalesce(h.n, 0), s.members - coalesce(x.n, 0) from size s left join hit h on h.list_id = s.list_id left join shut x on x.list_id = s.list_id where s.members > 0
  )
  select c.list_id, c.done, c.total, b.list_id is not null and cardinality(b.things) >= c.total, case when b.list_id is not null and c.done < c.total then public.my_badge_holds(c.list_id, c.part_id) else false end, b.year
  from counted c left join public.finished_lists b on b.user_id = (select auth.uid()) and b.list_id = c.list_id and b.part_id = c.part_id
$$;

-- In steps, and only the last one is checked as a whole.
set local check_function_bodies = off;
select pg_temp.put_in('public.my_parts_progress(bigint[], bigint[])', '  hit as (
    select w.list_id, w.part_id, count(distinct pc.entity_id)::int as n
', '  ticked as materialized (
    select distinct w.list_id, w.part_id, pc.entity_id
');
select pg_temp.put_in('public.my_parts_progress(bigint[], bigint[])', '    group by 1, 2
  )
  select w.list_id, w.part_id, coalesce(h.n, 0), c.members +', '  ),
  hit as (select t.list_id, t.part_id, count(*)::int as n from ticked t group by 1, 2),
  -- What is closed counts only for who has been there.
  shut as (
    select w.list_id, w.part_id, count(*)::int as n from want w join public.list_closed c on c.list_id = w.list_id and (c.always or public.is_closed(c.says))
    where exists (select 1 from public.list_member_places m where m.list_id = c.list_id and m.entity_id = c.entity_id and m.place_id = w.part_id offset 0)
      and (c.list_id, c.entity_id) not in (select t.list_id, t.entity_id from ticked t)
    group by 1, 2
  )
  select w.list_id, w.part_id, coalesce(h.n, 0), c.members - coalesce(s.n, 0) +');
set local check_function_bodies = on;
select pg_temp.put_in('public.my_parts_progress(bigint[], bigint[])', 'left join hit h on h.list_id = w.list_id and h.part_id = w.part_id',
  'left join hit h on h.list_id = w.list_id and h.part_id = w.part_id
  left join shut s on s.list_id = w.list_id and s.part_id = w.part_id');
select pg_temp.put_in('public.my_list_lines(bigint[])', 'select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members + public.my_waiting_in(l.list_id, l.part_id), e.fact, e.own',
  'select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members + public.my_waiting_in(l.list_id, l.part_id)
    - (select count(*)::int from public.list_closed x where x.list_id = l.list_id and (x.always or public.is_closed(x.says)) and (x.list_id, x.entity_id) not in (select t.list_id, t.entity_id from counts t)
        and exists (select 1 from public.list_member_places m where m.list_id = x.list_id and m.entity_id = x.entity_id and m.place_id = l.part_id offset 0)), e.fact, e.own');
select pg_temp.put_in('public.compare_list(text, text, text, integer, integer)', '(select count(*) from members)', '(select count(*) from members m where m.them or m.me
      or not exists (select 1 from public.list_closed c, li where c.list_id = li.id and c.entity_id = m.entity_id and (c.always or public.is_closed(c.says))))');

-- ── The page of a list ──────────────────────────────────────────────────────────────────────
/* On a list that shows a total what is closed stands at the bottom (apart), and it is out of the total everywhere (shut). */
set local check_function_bodies = off;
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', '  base as (
    select lm.entity_id,', '  closed as materialized (select c.entity_id from public.list_closed c where c.list_id = p_list_id and (c.always or public.is_closed(c.says))),
  base as (
    select lm.entity_id, lm.entity_id in (select c.entity_id from closed c) and not (r.entity_id is not null and off.entity_id is null) as shut,');
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', 'select count(*)::int as total, count(*) filter (where done)::int as done,',
  'select count(*) filter (where not shut)::int as total, count(*) filter (where shut)::int as shut, count(*) filter (where done)::int as done,
           p_sort <> ''near'' and nullif(trim(coalesce(p_q, '''')), '''') is null and (select coalesce(l.show_total, not l.yours_first) from public.lists l where l.id = p_list_id)
             and (count(*) <= 100 or (select l.show_total is true from public.lists l where l.id = p_list_id)) as apart,');
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', '  shut as (
    select e.id from public.entities e
    where p_sort = ''near'' and e.attributes ? ''closed'' and public.is_closed(e.attributes)
      and e.entity_type_id in (select ty.entity_type_id from public.list_types ty where ty.list_id = p_list_id)
  ),
', '');
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', 'b.entity_id not in (select id from shut)', 'b.entity_id not in (select c.entity_id from closed c)');
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', '    select * from hit
    order by
', '    select * from hit
    order by
      case when (select apart from stats) then shut end,
');
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', '      order by
        case when p_sort = ''rank''', '      order by
        case when s.apart then shown.shut end,
        case when p_sort = ''rank''');
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', '''total'', s.total,', '''total'', s.total, ''shut'', s.shut, ''apart'', s.apart,');
set local check_function_bodies = on;
select pg_temp.put_in('public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[], double precision, double precision)', '''closed'', closed,', '''closed'', closed, ''shut'', case when s.apart and shown.shut then true end,');

select pg_temp.put_in('public.my_long_list_page(bigint, bigint, text, integer, integer, text, text, double precision, double precision)', 'v_total int; v_done int;', 'v_total int; v_shut int; v_done int;');
select pg_temp.put_in('public.my_long_list_page(bigint, bigint, text, integer, integer, text, text, double precision, double precision)', 'into v_done, v_through from unnest(reached) id where id <> all (off);', 'into v_done, v_through from unnest(reached) id where id <> all (off);
  select count(*) into v_shut from public.list_closed c where c.list_id = p_list_id and (c.always or public.is_closed(c.says)) and (c.entity_id <> all (reached) or c.entity_id = any (off))
    and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = c.entity_id offset 0));');
select pg_temp.put_in('public.my_long_list_page(bigint, bigint, text, integer, integer, text, text, double precision, double precision)', '''total'', coalesce(v_total, 0),', '''total'', coalesce(v_total, 0) - v_shut,');

/* The badge you have for a list: whether you still have all of it, up to which year, the years of your logs and what was closed
   when you finished it and is open again now. Null: never finished. */
create function public.my_list_badge(p_list bigint, p_part bigint default null) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('holds', public.my_badge_holds(p_list, coalesce(p_part, 0)), 'had', cardinality(b.things), 'year', b.year, 'from', d.a, 'to', d.b,
    'again', (select coalesce(jsonb_agg(x.id::text), '[]') from unnest(b.closed) x(id)
      where exists (select 1 from public.list_members m where m.list_id = p_list and m.entity_id = x.id and not m.excluded offset 0)
        and not exists (select 1 from public.list_closed c where c.list_id = p_list and c.entity_id = x.id and (c.always or public.is_closed(c.says)) offset 0)
        and not exists (select 1 from public.my_reached_for(p_list) r where r.entity_id = x.id)))
  from public.finished_lists b
  cross join lateral (
    select extract(year from min(r.occurred_on))::int as a, extract(year from max(r.occurred_on))::int as b from public.log_reach r
    where r.user_id = (select auth.uid()) and r.status = 'logged' and r.occurred_on is not null
      and exists (select 1 from public.containment_closure c where c.descendant_id = r.entity_id and c.ancestor_id = any (b.things) offset 0)) d
  where b.user_id = (select auth.uid()) and b.list_id = p_list and b.part_id = coalesce(p_part, 0)
$$;

/* Writes down what you finished since the last time and says which: after a tick only the lists that one is on, else all you
   follow. again: it was finished before and something new on it is done now. Somebody ticking the same thing off and on
   again hears nothing. */
create function public.my_finish(p_entity bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_up bigint[]; c record; b public.finished_lists; v_things bigint[]; v_closed bigint[]; v_year int; v_new boolean; v_out jsonb := '[]';
begin
  if me is null then return v_out; end if;
  if p_entity is not null then
    v_up := array(select distinct x.ancestor_id from public.containment_closure x
      where x.descendant_id = coalesce((select m.surviving_id from public.entity_merges m where m.merged_id = p_entity and m.unmerged_at is null), p_entity));
  end if;
  for c in
    with mine as materialized (
      select f.list_id, case when f.whole then 0 else (select case when count(*) = 1 then min(p.part_id) end from public.list_part_choices p where p.user_id = me and p.list_id = f.list_id and p.shown) end as part_id
      from public.list_follows f where f.user_id = me and (v_up is null or exists (select 1 from public.list_members m where m.list_id = f.list_id and m.entity_id = any (v_up) and not m.excluded offset 0))
      union
      -- A short list of ours has a badge for everybody, also who doesn't follow it (my_badge_of()).
      select l.id, 0 from public.list_members m join public.lists l on l.id = m.list_id and l.is_official and l.visibility = 'public' and l.derived_from_entity_id is null
        join public.list_sizes z on z.list_id = l.id and z.members between 2 and 12
      where v_up is not null and m.entity_id = any (v_up) and not m.excluded and not exists (select 1 from public.list_follows f where f.user_id = me and f.list_id = l.id)
    ), counted as (
      select p.list_id, 0::bigint as part_id, p.done, p.total from public.my_lists_progress_in_parts(array(select m.list_id from mine m where m.part_id = 0)) p
      union all
      select p.list_id, p.part_id, p.done, p.total from public.my_parts_progress(array(select m.list_id from mine m where m.part_id > 0 order by m.list_id), array(select m.part_id from mine m where m.part_id > 0 order by m.list_id)) p
    )
    select l.id, l.name, l.slug, l.icon, l.hue, l.yearly, n.part_id, n.total, l.visibility = 'public' and s.pin_position is null and not coalesce(s.progress_hidden, false) as pin, coalesce(w.way, l.tick_word) as word, public.list_category(l.id) as category,
      case when n.part_id > 0 then (select jsonb_build_object('name', q.name, 'fact', q.fact, 'own', q.own) from public.part_names q where q.id = n.part_id) end as part
    from counted n join public.lists l on l.id = n.list_id
    left join public.user_list_settings s on s.user_id = me and s.list_id = l.id
    left join public.list_follows w on w.user_id = me and w.list_id = l.id
    -- The same rule as isFinished(): only what shows a total can be finished, so not a catalogue or a part of one, and not a list you made with everything ticked.
    where n.total > 0 and n.done >= n.total and coalesce(s.show_total, l.show_total, not l.yours_first and l.owner_id is distinct from me and n.total <= 100)
  loop
    select array_agg(k.id) filter (where k.done or not k.shut), array_agg(k.id) filter (where k.shut and not k.done), max(k.year_num) into v_things, v_closed, v_year from (
      select m.entity_id as id, m.year_num, x.entity_id is not null as shut, r.entity_id is not null and t.entity_id is null as done
      from public.list_members m
      left join public.list_closed x on x.list_id = m.list_id and x.entity_id = m.entity_id and (x.always or public.is_closed(x.says))
      left join public.my_reached_for(c.id) r on x.entity_id is not null and r.entity_id = m.entity_id
      left join public.list_tick_exceptions t on t.user_id = me and t.list_id = m.list_id and t.entity_id = m.entity_id
      where m.list_id = c.id and not m.excluded and (c.part_id = 0 or exists (select 1 from public.list_member_places p where p.list_id = c.id and p.entity_id = m.entity_id and p.place_id = c.part_id offset 0))
        and (m.list_id, m.entity_id) not in (select w.list_id, w.entity_id from public.waiting_for_others() w)) k;
    v_year := case when c.yearly then coalesce(v_year, extract(year from now())::int) end;
    select * into b from public.finished_lists z where z.user_id = me and z.list_id = c.id and z.part_id = c.part_id;
    v_new := b.user_id is null;
    continue when not v_new and v_things <@ b.things;
    insert into public.finished_lists (user_id, list_id, part_id, things, closed, year) values (me, c.id, c.part_id, v_things, coalesce(v_closed, '{}'), v_year)
      on conflict (user_id, list_id, part_id) do update set at = now(), things = excluded.things, closed = excluded.closed, year = excluded.year;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', c.id::text, 'name', c.name, 'slug', c.slug, 'icon', c.icon, 'hue', c.hue, 'category', c.category, 'word', c.word,
      'total', c.total, 'again', not v_new, 'year', v_year, 'part', c.part, 'partId', nullif(c.part_id, 0)::text, 'pin', c.pin) || coalesce((select jsonb_build_object('from', q -> 'from', 'to', q -> 'to') from public.my_list_badge(c.id, c.part_id) q), '{}'));
  end loop;
  return v_out;
end $$;

-- ── Seen by others ──────────────────────────────────────────────────────────────────────────
set local check_function_bodies = off;
select pg_temp.put_in('public.profile_page(text, text)', 'count(lm.entity_id)::int as total
', 'count(lm.entity_id) filter (where (r.entity_id is not null and sh.way is distinct from ''driven'' or w.entity_id is not null) and x.entity_id is null or z.entity_id is null)::int as total,
           -- Finished once, and still everything that was on it then. Without private logs, as all of this.
           min(b.at) is not null and bool_and((r.entity_id is not null and sh.way is distinct from ''driven'' or w.entity_id is not null) and x.entity_id is null or not lm.entity_id = any (b.things)) as holds, min(b.year) as year
');
select pg_temp.put_in('public.profile_page(text, text)', 'and x.entity_id = lm.entity_id
    group by sh.id', 'and x.entity_id = lm.entity_id
    left join public.list_closed z on z.list_id = lm.list_id and z.entity_id = lm.entity_id and (z.always or public.is_closed(z.says))
    left join public.finished_lists b on b.user_id = (select id from who) and b.list_id = sh.id
      and b.part_id = case when sh.whole then 0 when cardinality(sh.parts) = 1 then sh.parts[1] else -1 end
    group by sh.id');
select pg_temp.put_in('public.profile_page(text, text)', 'coalesce(s.show_total, l.show_total) as show_total', 'coalesce(s.show_total, l.show_total, case when l.yours_first then false end) as show_total');
set local check_function_bodies = on;
select pg_temp.put_in('public.profile_page(text, text)', '''total'', coalesce(c.total, 0),', '''total'', coalesce(c.total, 0), ''holds'', coalesce(c.holds, false), ''year'', c.year,');

-- ── The back-end, and who may do what ───────────────────────────────────────────────────────
select pg_temp.put_in('public.admin_save_list(bigint, jsonb)', '''part_of_id'', ''famous''', '''yearly'', ''part_of_id'', ''famous''');
select pg_temp.put_in('public.admin_save_list(bigint, jsonb)', '    picked = case when', '    yearly = case when v_changed ? ''yearly'' then coalesce((v_changed ->> ''yearly'')::boolean, false) else yearly end,
    picked = case when');
select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)', '''famous'', l.famous', '''yearly'', l.yearly, ''famous'', l.famous');
select pg_temp.put_in('public.health_area(text)', '''my_together'',', '''my_together'', ''my_finish'', ''my_badge_of'',');

revoke all on function public.keep_list_closed(bigint[], bigint[]), public.closed_members_changed(), public.closed_thing_changed(), public.my_badge_holds(bigint, bigint), public.my_followed_progress(),
  public.my_list_badge(bigint, bigint), public.my_finish(bigint) from public, anon, authenticated;
grant execute on function public.my_badge_holds(bigint, bigint), public.my_followed_progress(), public.my_list_badge(bigint, bigint), public.my_finish(bigint) to authenticated;

-- What was finished before today has its badge from the start, and nobody gets a pop-up about it.
do $$
declare u uuid; v_was text := current_setting('request.jwt.claims', true);
begin
  for u in select distinct f.user_id from public.list_follows f loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform public.my_finish();
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_was, ''), true);
end $$;
