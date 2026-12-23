-- The lists a thing counts for, with how near each is: 0 the thing itself is on it, 1 something it is a part of (an event's
-- track), 2 its city, 3 its country, 4 its continent. The page of a thing goes from near to far and leaves out what says little.
-- "offered": a list to suggest to somebody who doesn't follow it. Follows the same row rules as thing_lists().
create function public.thing_list_reach(p_id bigint)
returns table(list_id bigint, reach int, total int, offered boolean)
language sql stable set search_path to ''
as $$
  select x.list_id, x.reach, coalesce(z.members, 0), l.derived_from_entity_id is null and l.taken_down_at is null and l.left_at is null
      and l.visibility = 'public' and (l.owner_id is null or l.review_state = 'approved')
  from (
    select lm.list_id, min(case when cc.ancestor_id = p_id then 0 else case t.key when 'continent' then 4 when 'country' then 3 when 'territory' then 3
        when 'city' then 2 else 1 end end)::int as reach
    from public.containment_closure cc
    join public.list_members lm on lm.entity_id = cc.ancestor_id and not lm.excluded
    join public.entities a on a.id = cc.ancestor_id
    join public.entity_types t on t.id = a.entity_type_id
    where cc.descendant_id = p_id
    group by lm.list_id
  ) x
  join public.lists l on l.id = x.list_id
  left join public.list_sizes z on z.list_id = x.list_id
$$;
revoke all on function public.thing_list_reach(bigint) from public;
grant execute on function public.thing_list_reach(bigint) to anon, authenticated;
