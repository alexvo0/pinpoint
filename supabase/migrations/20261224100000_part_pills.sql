-- A list shows only a few pills that filter it, and the rest in a pop-up: which ones fit this person, and finding a part by name.
set local lock_timeout = '3s';

-- The parts of a list the caller added themselves. Definer, because without an account the table can't be read: then it is empty.
create function public.my_shown_parts(p_list bigint) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select part_id from public.list_part_choices where user_id = (select auth.uid()) and list_id = p_list and shown
$$;
revoke all on function public.my_shown_parts(bigint) from public;
grant execute on function public.my_shown_parts(bigint) to anon, authenticated;

-- Up to three parts for the pills: the ones you follow, then the places where you ticked most, with a spot for where you are
-- now (p_city, or else its country) unless you follow three. With only one of these, the bigger place around it comes too;
-- with none, the biggest parts. A part needs ten things, fewer on a short list.
create function public.my_part_pills(p_list bigint, p_city bigint default null)
returns table(entity_id bigint, name text, part_type text, members integer)
language sql stable set search_path = '' as $$
  with cand as materialized (
    select c.place_id, e.canonical_name as name, case t.key when 'territory' then 'country' else t.key end as kind, c.members
    from public.list_sizes z
    join public.list_place_counts c on c.list_id = z.list_id and c.members < z.members and c.members >= least(10, greatest(2, z.members / 10))
    join public.entities e on e.id = c.place_id
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
    where z.list_id = p_list
  ),
  hit as materialized (
    select pc.place_id, count(distinct pc.entity_id) as n
    from public.my_reached_entities() r
    join public.list_member_places pc on pc.entity_id = r.entity_id and pc.list_id = p_list
    join public.list_members lm on lm.list_id = p_list and lm.entity_id = pc.entity_id and not lm.excluded
    where not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = pc.entity_id)
    group by 1
  ),
  mine as materialized (
    select c.*, coalesce(h.n, 0) as n, f.id is not null as followed
    from cand c
    left join hit h using (place_id)
    left join public.my_shown_parts(p_list) f(id) on f.id = c.place_id
    where f.id is not null or h.n > 0
  ),
  -- Of a place and one inside it with the same ticks the inner one says more, and a continent only comes when nothing smaller does.
  fits as (
    select a.place_id, a.followed, row_number() over (order by a.followed desc, a.n desc, a.n::float / a.members desc, a.place_id) as nr
    from mine a
    where a.followed
      or (a.kind <> 'continent' or not exists (select 1 from mine b where b.kind <> 'continent'))
        and not exists (select 1 from mine b
                        join public.containment_closure cc on cc.descendant_id = b.place_id and cc.ancestor_id = a.place_id
                          and cc.kind = 'geographic' and cc.depth > 0
                        where b.n = a.n)
  ),
  near as (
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
    left join lateral (
      select min(cc.depth) as depth from yours y
      join public.containment_closure cc on cc.descendant_id = y.place_id and cc.ancestor_id = c.place_id and cc.kind = 'geographic' and cc.depth > 0) up on true
    where c.place_id not in (select place_id from yours)
  ),
  pick as (
    select * from yours
    union all
    select * from more where nr - 4 <= case (select count(*) from yours) when 0 then 3 when 1 then 1 else 0 end
  )
  select c.place_id, c.name, c.kind, c.members
  from pick x join cand c using (place_id)
  order by x.nr
  limit 3
$$;
revoke all on function public.my_part_pills(bigint, bigint) from public;
grant execute on function public.my_part_pills(bigint, bigint) to anon, authenticated;

-- The parts of one list with this name, for the search in the pop-up. A city says which country it is in.
create function public.list_find_parts(p_list bigint, p_q text)
returns table(entity_id bigint, name text, part_type text, members integer, inside text)
language sql stable set search_path = '' as $$
  with w as (select replace(replace(replace(public.f_unaccent(trim(p_q)), '\', ''), '%', ''), '_', '') as word)
  select e.id, e.canonical_name, case t.key when 'territory' then 'country' else t.key end, c.members,
         case when t.key = 'city' then (
           select p.canonical_name from public.containment_closure cc
           join public.entities p on p.id = cc.ancestor_id
           join public.entity_types pt on pt.id = p.entity_type_id and pt.key in ('country', 'territory')
           where cc.descendant_id = e.id and cc.kind = 'geographic' order by cc.depth limit 1) end
  from w
  join public.list_place_counts c on c.list_id = p_list
  join public.entities e on e.id = c.place_id
  join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'city')
  where length(w.word) > 1
    and (e.name_key like '%' || w.word || '%'
      or exists (select 1 from public.entity_aliases a where a.entity_id = e.id and public.f_unaccent(a.alias) like w.word || '%'))
  order by e.name_key like w.word || '%' desc, c.members desc, e.canonical_name
  limit 20
$$;
revoke all on function public.list_find_parts(bigint, text) from public;
grant execute on function public.list_find_parts(bigint, text) to anon, authenticated;
