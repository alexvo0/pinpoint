-- One list page: start order per list, a "part" per person that changes what counts, and one read for all rows.

alter table public.lists add column if not exists default_order text
  check (default_order in ('rank','season','newest','oldest','nearest','visited','logged','az'));
comment on column public.lists.default_order is 'Order the list opens in; null = the app chooses (rank, then year, then A to Z or logged last for long lists).';

alter table public.user_list_settings add column if not exists part_id bigint references public.entities(id) on delete set null;
comment on column public.user_list_settings.part_id is 'The part of the list that counts for this person (a continent or country); null = the whole list.';
grant insert (part_id), update (part_id) on public.user_list_settings to authenticated;

-- Parts a list can be narrowed to: continents (or countries, when it sits in one continent) that hold its members.
create or replace function public.list_parts(p_list_id bigint)
returns table(entity_id bigint, name text, members int, part_type text)
language sql stable set search_path to ''
as $$
  with m as (select lm.entity_id from public.list_members lm where lm.list_id = p_list_id and not lm.excluded),
  anc as (
    select t.key as part_type, cc.ancestor_id, count(distinct m.entity_id)::int as n
    from m
    join public.containment_closure cc on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.ancestor_id <> m.entity_id
    join public.entities a on a.id = cc.ancestor_id
    join public.entity_types t on t.id = a.entity_type_id and t.key in ('continent','country')
    group by 1, 2
  ),
  pick as (
    select case when (select count(*) from anc where part_type = 'continent') >= 2 then 'continent' else 'country' end as k
  )
  select a.ancestor_id, e.canonical_name, a.n, a.part_type
  from anc a join pick on a.part_type = pick.k
  join public.entities e on e.id = a.ancestor_id
  where (select count(*) from m) > 8 and (select count(*) from anc, pick where anc.part_type = pick.k) between 2 and 60
  order by a.n desc, e.canonical_name
$$;

-- Every row of a list for the signed-in person, as one JSON array (no row cap), optionally inside one part.
create or replace function public.my_list_view(p_list_id bigint, p_part bigint default null)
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
  rows as (
    select e.id, e.canonical_name, e.slug, lm.rank, lm.ordinal, t.key as type_key,
           r.entity_id is not null as done, coalesce(mine.logged, false) as logged, coalesce(mine.wished, false) as wished,
           mine.rating, mine.last_at,
           e.lat::double precision as lat, e.lng::double precision as lng,
           nullif(substring(coalesce(e.attributes->>'year', e.attributes->>'dateInscribed') from '^\d{4}'), '')::int as year,
           (select min(c.natural_key) from public.containment_closure cc
              join public.entities c on c.id = cc.ancestor_id
              join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'country'
            where cc.descendant_id = e.id and cc.kind = 'geographic') as country
    from public.list_members lm
    join public.entities e on e.id = lm.entity_id
    join public.entity_types t on t.id = e.entity_type_id
    left join r on r.entity_id = lm.entity_id
    left join mine on mine.entity_id = lm.entity_id
    where lm.list_id = p_list_id and not lm.excluded
      and (p_part is null or exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p_part))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id::text, 'name', canonical_name, 'slug', slug, 'rank', rank, 'ordinal', ordinal, 'type', type_key,
    'done', done, 'logged', logged, 'wished', wished, 'rating', rating, 'last_at', last_at,
    'lat', lat, 'lng', lng, 'year', year, 'country', country)), '[]'::jsonb)
  from rows
$$;

-- Like my_lists_progress, but each list counts only inside the part the person chose (for Home, if it follows parts).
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
         count(distinct lm.entity_id) filter (where r.entity_id is not null)::int,
         count(distinct lm.entity_id)::int
  from public.list_members lm
  left join r on r.entity_id = lm.entity_id
  left join parts p on p.list_id = lm.list_id
  where lm.list_id = any(p_list_ids) and not lm.excluded
    and (p.part_id is null or exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p.part_id))
  group by lm.list_id
$$;

grant execute on function public.list_parts(bigint) to anon, authenticated;
grant execute on function public.my_list_view(bigint, bigint) to anon, authenticated;
grant execute on function public.my_lists_progress_in_parts(bigint[]) to anon, authenticated;
