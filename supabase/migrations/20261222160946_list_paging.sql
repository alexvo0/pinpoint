-- Long lists: the database sorts, filters and pages, so a list of a million things sends one page.

create index if not exists list_members_list_entity on public.list_members (list_id, entity_id) where not excluded;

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
  base as (
    select lm.entity_id, lm.rank, e.canonical_name as name, e.slug, t.key as type_key,
           r.entity_id is not null as done, coalesce(mine.logged, false) as logged, coalesce(mine.wished, false) as wished,
           mine.rating, mine.last_at,
           nullif(substring(coalesce(e.attributes->>'year', e.attributes->>'dateInscribed') from '^\d{4}'), '')::int as year,
           regexp_replace(e.canonical_name, '^[^[:alnum:]]+|^(The|De|La|Le|Il|El) ', '', 'gi') as sort_name
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join r on r.entity_id = lm.entity_id
    left join mine on mine.entity_id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded
      and (p_part is null or exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p_part))
  ),
  stats as (
    select count(*)::int as total, count(*) filter (where done)::int as done,
           bool_or(rank is not null) as ranked, count(year) > count(*) / 2 as years, bool_or(rating is not null) as rated
    from base
  ),
  hit as (
    select * from base
    where case when coalesce(trim(p_q), '') <> '' then public.f_unaccent(name) like '%' || public.f_unaccent(trim(p_q)) || '%'
               when p_filter = 'logged' then done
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
  )
  select jsonb_build_object(
    'total', s.total, 'done', s.done, 'ranked', s.ranked, 'years', s.years, 'rated', s.rated,
    'matched', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', entity_id::text, 'name', name, 'slug', slug, 'rank', rank, 'type', type_key, 'done', done, 'logged', logged,
        'wished', wished, 'rating', rating, 'year', year,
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

-- Places of a list for its map. Up to p_max points come one by one; above that they are grouped on a grid
-- (x, y on a 1000 x 1000 Web Mercator square, as the app draws), with a count and how many are done.
create or replace function public.my_list_points(p_list_id bigint, p_part bigint default null, p_max int default 4000)
returns jsonb
language sql stable set search_path to ''
as $$
  with r as (select entity_id from public.my_reached_entities()),
  pts as (
    select (e.lng::double precision + 180) / 360 * 1000 as x,
           (1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, e.lat::double precision))) / 2)) / pi()) / 2 * 1000 as y,
           r.entity_id is not null as done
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

-- Search: two indexed lookups (names, aliases) instead of one scan.
create or replace function public.search_things(p_q text, p_category text default null, p_limit int default 30)
returns jsonb
language sql stable set search_path to ''
as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  cand as (
    select e.id from public.entities e, q
    where length(q.s) >= 2 and public.f_unaccent(e.canonical_name) like '%' || q.s || '%'
    union
    select a.entity_id from public.entity_aliases a, q
    where length(q.s) >= 2 and public.f_unaccent(a.alias) like '%' || q.s || '%'
  ),
  hit as (
    select e.id, e.canonical_name, e.slug, e.entity_type_id,
           extensions.word_similarity((select s from q), public.f_unaccent(e.canonical_name)) as score,
           public.f_unaccent(e.canonical_name) like (select s from q) || '%' as prefix
    from cand join public.entities e on e.id = cand.id
    where e.status = 'active'
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  ),
  typed as (
    select h.*, t.key as type_key, coalesce(t2.key, t.key) as shown_key
    from hit h join public.entity_types t on t.id = h.entity_type_id
    left join public.entity_types t2 on t2.id = t.shown_under_id
    where p_category is null or coalesce(t2.key, t.key) = p_category
    order by h.prefix desc, h.score desc, length(h.canonical_name), h.canonical_name
    limit least(greatest(p_limit, 1), 100)
  ),
  r as (select entity_id from public.my_reached_entities())
  select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'name', canonical_name, 'slug', slug, 'type', type_key,
    'category', shown_key, 'done', exists (select 1 from r where r.entity_id = typed.id),
    'country', (select min(c.natural_key) from public.containment_closure cc
                  join public.entities c on c.id = cc.ancestor_id
                  join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
                where cc.descendant_id = typed.id and cc.kind = 'geographic'))
    order by prefix desc, score desc, length(canonical_name), canonical_name), '[]'::jsonb)
  from typed
$$;

grant execute on function public.my_list_page(bigint, bigint, text, text, text, int, int) to anon, authenticated;
grant execute on function public.my_list_points(bigint, bigint, int) to anon, authenticated;
