-- Reads for the app as the signed-in person (security invoker, so RLS applies).
-- A member is done when you logged it or anything inside it (closure, any edge kind), through live merges.

create or replace function public.my_reached_entities()
returns table (entity_id bigint)
language sql stable security invoker set search_path = '' as $$
  select distinct cc.ancestor_id
  from public.logs l
  left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  join public.containment_closure cc on cc.descendant_id = coalesce(m.surviving_id, l.entity_id)
  where l.user_id = (select auth.uid()) and l.status = 'logged'
$$;

-- Done and total per list, counted once per member whatever the mode.
create or replace function public.my_lists_progress(p_list_ids bigint[])
returns table (list_id bigint, done int, total int)
language sql stable security invoker set search_path = '' as $$
  with r as (select entity_id from public.my_reached_entities())
  select lm.list_id,
         count(distinct lm.entity_id) filter (where r.entity_id is not null)::int,
         count(distinct lm.entity_id)::int
  from public.list_members lm
  left join r on r.entity_id = lm.entity_id
  where lm.list_id = any(p_list_ids) and not lm.excluded
  group by lm.list_id
$$;

-- The rows of one list with your state: done (counted), logged (a log on this very thing), wished.
create or replace function public.my_list_rows(p_list_id bigint)
returns table (entity_id bigint, name text, slug text, rank int, ordinal int,
               entity_type_key text, done boolean, logged boolean, wished boolean,
               lat double precision, lng double precision)
language sql stable security invoker set search_path = '' as $$
  with r as (select entity_id from public.my_reached_entities()),
  mine as (
    select coalesce(m.surviving_id, l.entity_id) as entity_id,
           bool_or(l.status = 'logged') as logged, bool_or(l.status = 'wishlisted') as wished
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where l.user_id = (select auth.uid())
    group by 1
  )
  select e.id, e.canonical_name, e.slug, lm.rank, lm.ordinal, t.key,
         r.entity_id is not null, coalesce(mine.logged, false), coalesce(mine.wished, false),
         e.lat::double precision, e.lng::double precision
  from public.list_members lm
  join public.entities e on e.id = lm.entity_id
  join public.entity_types t on t.id = e.entity_type_id
  left join r on r.entity_id = lm.entity_id
  left join mine on mine.entity_id = lm.entity_id
  where lm.list_id = p_list_id and not lm.excluded
$$;

grant execute on function public.my_reached_entities() to anon, authenticated;
grant execute on function public.my_lists_progress(bigint[]) to anon, authenticated;
grant execute on function public.my_list_rows(bigint) to anon, authenticated;
