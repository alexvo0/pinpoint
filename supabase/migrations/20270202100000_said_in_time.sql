-- Which series a race is in, asked by every page with a list. Behind the row rules it looked at 76,000 blocks, and in a busy moment
-- it ran out of time, was never kept in the shared cache and was asked again by the next page (31 Dec 2026). With the rules
-- written out it reads 750: only our own public lists, and nothing that waits for the back-end.
create or replace function public.said_on_things() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ours as materialized (select l.id, l.said_as, l.part_of_id from public.lists l where l.is_official and l.visibility = 'public'),
    waits as materialized (select w.list_id, w.entity_id from public.list_waiting w),
    l as materialized (select o.id, o.said_as, coalesce(z.members, 0) as n from ours o left join public.list_sizes z on z.list_id = o.id
      where o.said_as is not null and o.part_of_id is not null),
    m as (select m.entity_id, jsonb_agg(l.id) as on_lists from l join public.list_members m on m.list_id = l.id
      where not m.excluded and (m.list_id, m.entity_id) not in (select w.list_id, w.entity_id from waits w) group by m.entity_id),
    t as materialized (select t.id, t.name, (select max(c.members) from public.list_place_counts c where c.place_id = t.id and c.list_id in (select o.id from ours o)) as n
      from public.category_facts f join public.category_types t on t.entity_type_id = f.entity_type_id and t.key = f.key where f.said)
  select jsonb_build_object('facts', coalesce((
      select jsonb_object_agg(x.entity_id, x.names) from (
        select y.entity_id, jsonb_agg(y.name order by y.n, y.name) as names from (
          select distinct p.entity_id, t.name, t.n from t join public.list_member_places p on p.place_id = t.id
          where p.list_id in (select o.id from ours o) and (p.list_id, p.entity_id) not in (select w.list_id, w.entity_id from waits w)) y
        group by y.entity_id) x), '{}'), 'lists', coalesce((select jsonb_agg(jsonb_build_array(l.id, l.said_as, l.n) order by l.n, l.id) from l), '[]'),
    'things', coalesce((select jsonb_object_agg(m.entity_id, m.on_lists) from m), '{}'))
$$;
revoke all on function public.said_on_things() from public;
grant execute on function public.said_on_things() to anon, authenticated;
