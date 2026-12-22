-- Things ticked through another log (Amsterdam, because you logged its stadium): the reason, and unticking.

-- Unticking such a thing holds on one list only and never touches the log behind it (Alex, 22 Dec).
-- It stays off, whatever you log inside it later, until you tick the thing itself.
create table public.list_tick_exceptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  list_id bigint not null references public.lists(id) on delete cascade,
  entity_id bigint not null references public.entities(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, list_id, entity_id)
);
create index list_tick_exceptions_list_idx on public.list_tick_exceptions (list_id);
create index list_tick_exceptions_entity_idx on public.list_tick_exceptions (entity_id);
comment on table public.list_tick_exceptions is 'Things a person unticked on one list although a log inside them counts. Leaves the logs alone.';

-- The line that explains these ticks shows once per list and once per thing.
create table public.tick_explained (
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (subject in ('list', 'entity')),
  subject_id bigint not null,
  created_at timestamptz not null default now(),
  primary key (user_id, subject, subject_id)
);
comment on table public.tick_explained is 'Lists and things where the person has seen the line about ticks that come from other logs.';

alter table public.list_tick_exceptions enable row level security;
create policy "own tick exceptions" on public.list_tick_exceptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter table public.tick_explained enable row level security;
create policy "own explained ticks" on public.tick_explained for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.list_tick_exceptions, public.tick_explained to authenticated;
-- Signed out, the list functions still read this table (and find nothing, because no policy lets them).
grant select on public.list_tick_exceptions to anon;

-- Ticking or logging the thing itself brings the tick back on every list.
create or replace function public.clear_tick_exceptions() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.list_tick_exceptions
  where user_id = new.user_id and entity_id in (new.entity_id, public.resolve_entity(new.entity_id));
  return null;
end $$;
revoke execute on function public.clear_tick_exceptions() from public, anon, authenticated;
create trigger logs_clear_tick_exceptions after insert or update of status, entity_id on public.logs
  for each row when (new.status = 'logged') execute function public.clear_tick_exceptions();

-- The things you logged inside one thing, newest first: the answer to "why is this ticked?". Your own logs only.
create or replace function public.my_through(p_entity_id bigint, p_limit int default 20)
returns jsonb
language sql stable set search_path to ''
as $$
  with mine as (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id, max(l.created_at) as last_at,
           max(extract(year from l.occurred_on))::int as year
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid()) and l.status = 'logged'
    group by 1
  ),
  hit as (
    select e.id, e.canonical_name, e.slug, t.key as type_key, m.year, m.last_at
    from mine m
    join public.entities e on e.id = m.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    where e.id <> p_entity_id
      and exists (select 1 from public.containment_closure cc where cc.descendant_id = e.id and cc.ancestor_id = p_entity_id)
  ),
  top as (select * from hit order by last_at desc, id limit least(greatest(p_limit, 1), 100))
  select jsonb_build_object('n', (select count(*) from hit), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key, 'year', year)
                     order by last_at desc, id) from top), '[]'::jsonb))
$$;
grant execute on function public.my_through(bigint, int) to anon, authenticated;

-- The functions below are the live ones with that rule added; my_list_page also gives the reason per row.

create or replace function public.my_list_page(
  p_list_id bigint, p_part bigint default null, p_filter text default 'all', p_sort text default 'az',
  p_q text default null, p_limit int default 16, p_offset int default 0)
returns jsonb
language sql stable set search_path to ''
as $$
  with r as (select entity_id from public.my_reached_entities()),
  mine as (
    select coalesce(mg.surviving_id, l.entity_id) as entity_id,
           bool_or(l.status = 'logged') as logged, bool_or(l.status = 'wishlisted') as wished,
           max(l.rating) filter (where l.status = 'logged') as rating,
           max(l.created_at) filter (where l.status = 'logged') as last_at
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid())
    group by 1
  ),
  off as (
    select x.entity_id from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id
  ),
  base as (
    select lm.entity_id, lm.rank, e.canonical_name as name, e.slug, t.key as type_key,
           r.entity_id is not null and off.entity_id is null as done, coalesce(mine.logged, false) as logged, coalesce(mine.wished, false) as wished,
           mine.rating, mine.last_at,
           nullif(substring(coalesce(e.attributes->>'year', e.attributes->>'dateInscribed') from '^\d{4}'), '')::int as year,
           regexp_replace(e.canonical_name, '^[^[:alnum:]]+|^(The|De|La|Le|Il|El) ', '', 'gi') as sort_name
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join r on r.entity_id = lm.entity_id
    left join mine on mine.entity_id = lm.entity_id
    left join off on off.entity_id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded
      and (p_part is null or exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p_part))
  ),
  stats as (
    select count(*)::int as total, count(*) filter (where done)::int as done,
           count(*) filter (where done and not logged)::int as through,
           bool_or(rank is not null) as ranked, count(year) > count(*) / 2 as years, bool_or(rating is not null) as rated
    from base
  ),
  hit as (
    select * from base
    where case when coalesce(trim(p_q), '') <> '' then public.f_unaccent(name) like '%' || public.f_unaccent(trim(p_q)) || '%'
               when p_filter = 'logged' then done
               when p_filter = 'through' then done and not logged
               when p_filter = 'notyet' then not done
               when p_filter = 'later' then wished and not done
               else true end
  ),
  page as (
    select * from hit
    order by
      case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
      case when p_sort = 'newest' then year end desc nulls last,
      case when p_sort = 'oldest' then year end asc nulls last,
      case when p_sort = 'stars' then rating end desc nulls last,
      case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
      lower(sort_name), entity_id
    limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  ),
  -- Why a row is ticked without a log of its own: your newest log inside it, and how many things there are.
  -- Only for the rows of this page, and only from your own logs.
  via as (
    select p.entity_id, count(distinct i.id)::int as n, (array_agg(i.canonical_name order by m.last_at desc, i.id))[1] as name
    from page p
    join public.containment_closure cc on cc.ancestor_id = p.entity_id and cc.descendant_id <> p.entity_id
    join mine m on m.entity_id = cc.descendant_id and m.logged
    join public.entities i on i.id = m.entity_id
    where p.done and not p.logged
    group by p.entity_id
  )
  select jsonb_build_object(
    'total', s.total, 'done', s.done, 'through', s.through, 'ranked', s.ranked, 'years', s.years, 'rated', s.rated,
    'matched', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', entity_id::text, 'name', name, 'slug', slug, 'rank', rank, 'type', type_key, 'done', done, 'logged', logged,
        'wished', wished, 'rating', rating, 'year', year,
        'via', (select jsonb_build_object('name', via.name, 'n', via.n) from via where via.entity_id = page.entity_id),
        'country', (select min(c.natural_key) from public.containment_closure cc
                      join public.entities c on c.id = cc.ancestor_id
                      join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
                    where cc.descendant_id = page.entity_id and cc.kind = 'geographic'))
      order by
        case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
        case when p_sort = 'newest' then year end desc nulls last,
        case when p_sort = 'oldest' then year end asc nulls last,
        case when p_sort = 'stars' then rating end desc nulls last,
        case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
        lower(sort_name), entity_id) from page), '[]'::jsonb))
  from stats s
$$;

create or replace function public.my_list_points(p_list_id bigint, p_part bigint default null, p_max int default 4000)
returns jsonb
language sql stable set search_path to ''
as $$
  with r as (select entity_id from public.my_reached_entities()),
  pts as (
    select (e.lng::double precision + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, e.lat::double precision))) / 2)) / pi()) / 2 * 1000 as y,
           r.entity_id is not null and not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id) as done
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    left join r on r.entity_id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded and e.lat is not null and e.lng is not null
      and (p_part is null or exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p_part))
  ),
  n as (select count(*) as c from pts),
  cell as (select case when (select c from n) <= p_max then 0 else greatest(1.0, sqrt((select c from n)::float / p_max) * 4) end as s)
  select jsonb_build_object('count', (select c from n), 'grouped', (select s from cell) > 0, 'points', coalesce(jsonb_agg(p), '[]'::jsonb))
  from (
    select jsonb_build_array(round(avg(x)::numeric, 2), round(avg(y)::numeric, 2), count(*) filter (where done), count(*)) as p
    from pts, cell
    group by case when cell.s = 0 then x else floor(x / cell.s) end, case when cell.s = 0 then y else floor(y / cell.s) end
  ) g
$$;

create or replace function public.my_lists_progress_in_parts(p_list_ids bigint[])
returns table(list_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  with r as (select entity_id from public.my_reached_entities()),
  parts as (
    select s.list_id, s.part_id from public.user_list_settings s
    where s.user_id = (select auth.uid()) and s.part_id is not null
  )
  select lm.list_id,
         count(distinct lm.entity_id) filter (where r.entity_id is not null and x.entity_id is null)::int,
         count(distinct lm.entity_id)::int
  from public.list_members lm
  left join r on r.entity_id = lm.entity_id
  left join public.list_tick_exceptions x
    on x.user_id = (select auth.uid()) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
  left join parts p on p.list_id = lm.list_id
  where lm.list_id = any(p_list_ids) and not lm.excluded
    and (p.part_id is null or exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p.part_id))
  group by lm.list_id
$$;

create or replace function public.recompute_user_progress(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.user_list_progress where user_id = p_user_id;
  with user_logs as (
    select coalesce(m.surviving_id, l.entity_id) as entity_id, l.mode
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = p_user_id and l.status = 'logged'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id, ul.mode
    from user_logs ul join public.containment_closure cc on cc.descendant_id = ul.entity_id
  ),
  totals as (
    select list_id, count(*)::int as total from public.list_members where excluded = false group by list_id
  )
  insert into public.user_list_progress (user_id, list_id, mode, logged_count, total_count, updated_at)
  select p_user_id, lm.list_id, r.mode, count(distinct lm.entity_id)::int, t.total, now()
  from public.list_members lm
  join reached r on r.entity_id = lm.entity_id
  join totals t on t.list_id = lm.list_id
  where lm.excluded = false
    and not exists (select 1 from public.list_tick_exceptions x where x.user_id = p_user_id and x.list_id = lm.list_id and x.entity_id = lm.entity_id)
  group by lm.list_id, r.mode, t.total;
end $$;

create or replace function public.profile_stat_frames(p_user_id uuid, p_limit int default 6)
returns table(list_id bigint, list_name text, list_slug text, place_id bigint, place_name text,
              logged_count int, total_count int, rate real, score real)
language sql stable security definer set search_path = '' as $$
  with allowed as (
    select 1 from public.profiles p
    where p.id = p_user_id and (p.profile_public or p.id = auth.uid())
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    join public.containment_closure cc on cc.descendant_id = coalesce(m.surviving_id, l.entity_id)
    where l.user_id = p_user_id and l.status = 'logged' and exists (select 1 from allowed)
  ),
  global as (
    select p.list_id, max(p.logged_count)::int as logged, max(p.total_count)::int as total
    from public.user_list_progress p
    where p.user_id = p_user_id and exists (select 1 from allowed)
      and (p_user_id = auth.uid() or not exists (
        select 1 from public.user_list_settings s
        where s.user_id = p.user_id and s.list_id = p.list_id and s.progress_hidden))
    group by p.list_id
  ),
  scoped as (
    select lmp.list_id, lmp.place_id,
           count(distinct lmp.entity_id) filter (where r.entity_id is not null)::int as logged,
           count(distinct lmp.entity_id)::int as total
    from public.list_member_places lmp
    join global g on g.list_id = lmp.list_id and g.logged > 0 and g.total >= 20
    left join reached r on r.entity_id = lmp.entity_id
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = p_user_id and x.list_id = lmp.list_id and x.entity_id = lmp.entity_id)
    where lmp.place_id in (select entity_id from reached)
    group by lmp.list_id, lmp.place_id
  ),
  frames as (
    select g.list_id, null::bigint as place_id, g.logged, g.total, 1.0::real as w
    from global g where g.total >= 5 and g.logged >= 2
    union all
    select s.list_id, s.place_id, s.logged, s.total, 0.9::real
    from scoped s join global g on g.list_id = s.list_id
    where s.total >= 5 and s.logged >= 2 and s.total < g.total
  ),
  scored as (
    select f.*, (f.logged::real / f.total)::real as rate,
           ((f.logged::real / f.total) * coalesce(c.completability, 0.5)
             * least(1.0, ln(f.logged + 1) / ln(20)) * f.w)::real as score
    from frames f
    join public.lists l on l.id = f.list_id
    left join public.catalogues c on c.id = l.catalogue_id
  ),
  best as (select distinct on (s.list_id) s.* from scored s order by s.list_id, s.score desc)
  select b.list_id, l.name, l.slug, b.place_id, pe.canonical_name, b.logged, b.total, b.rate, b.score
  from best b
  join public.lists l on l.id = b.list_id
  left join public.entities pe on pe.id = b.place_id
  order by b.score desc, l.name
  limit p_limit;
$$;
