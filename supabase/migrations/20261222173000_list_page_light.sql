set lock_timeout = '8s';
-- Long lists (McDonald's, 41,000 rows) timed out for signed-out visitors (3 s limit) on a cold cache.
-- The page now reads only small stored columns for every member, through a covering index,
-- and fetches names, slugs and categories for the rows on screen only.
alter table public.entities add column if not exists year_num int generated always as
  (nullif(substring(coalesce(attributes->>'year', attributes->>'dateInscribed') from '^\d{4}'), '')::int) stored;
create index if not exists entities_list_cols on public.entities (id) include (sort_key, year_num);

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
           max(l.created_at) filter (where l.status = 'logged') as last_at,
           (max(extract(year from l.occurred_on)) filter (where l.status = 'logged'))::int as logged_year
    from public.logs l
    left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
    where l.user_id = (select auth.uid())
    group by 1
  ),
  off as (
    select x.entity_id from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id
  ),
  qs as (select nullif(public.f_unaccent(trim(coalesce(p_q, ''))), '') as q),
  -- Things on the list found through a place name ("Italy", a city): only when searching.
  qplace as (
    select distinct pc.entity_id from qs, public.list_member_places pc
    join public.entities pe on pe.id = pc.place_id
    where qs.q is not null and pc.list_id = p_list_id and pe.name_key like qs.q || '%'
  ),
  base as (
    select lm.entity_id, lm.rank, e.sort_key as sort_name, e.year_num as year,
           r.entity_id is not null and off.entity_id is null as done, coalesce(mine.logged, false) as logged,
           coalesce(mine.wished, false) as wished, mine.rating, mine.last_at, mine.logged_year
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    left join r on r.entity_id = lm.entity_id
    left join mine on mine.entity_id = lm.entity_id
    left join off on off.entity_id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
  ),
  stats as (
    select count(*)::int as total, count(*) filter (where done)::int as done,
           count(*) filter (where done and not logged)::int as through,
           bool_or(rank is not null) as ranked, count(year) > count(*) / 2 as years, bool_or(rating is not null) as rated
    from base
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
  ),
  page as (
    select * from hit
    order by
      case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
      case when p_sort = 'newest' then year end desc nulls last,
      case when p_sort = 'oldest' then year end asc nulls last,
      case when p_sort = 'stars' then rating end desc nulls last,
      case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
      sort_name, entity_id
    limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  ),
  shown as (
    select p.*, e.canonical_name as name, e.slug, t.key as type_key
    from page p join public.entities e on e.id = p.entity_id join public.entity_types t on t.id = e.entity_type_id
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
        'wished', wished, 'rating', rating, 'year', year, 'logged_year', logged_year,
        'place', coalesce(
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
           where cc.descendant_id = shown.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1),
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
           where cc.descendant_id = shown.entity_id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1)),
        'via', (select jsonb_build_object('name', via.name, 'n', via.n) from via where via.entity_id = shown.entity_id),
        'country', (select min(c.natural_key) from public.containment_closure cc
                      join public.entities c on c.id = cc.ancestor_id
                      join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
                    where cc.descendant_id = shown.entity_id and cc.kind = 'geographic'))
      order by
        case when p_sort = 'rank' then coalesce(rank, 1000000000) end,
        case when p_sort = 'newest' then year end desc nulls last,
        case when p_sort = 'oldest' then year end asc nulls last,
        case when p_sort = 'stars' then rating end desc nulls last,
        case when p_sort = 'logged' then coalesce(last_at, case when done then 'epoch'::timestamptz end) end desc nulls last,
        sort_name, entity_id) from shown), '[]'::jsonb))
  from stats s
$$;
