-- Runs after every tick. It counted the members of every list there is and wrote all of somebody's counts again. Now it starts
-- from what they reached, reads the sizes that are kept anyway, and writes only the counts that changed.
set local lock_timeout = '3s';
create or replace function public.recompute_user_progress(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with reached as materialized (
    select distinct cc.ancestor_id as entity_id, l.mode
    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    cross join lateral (select c.ancestor_id from public.containment_closure c where c.descendant_id = coalesce(m.surviving_id, l.entity_id) offset 0) cc
    where l.user_id = p_user_id and l.status = 'logged'
  ),
  fresh as materialized (
    select lm.list_id, r.mode, count(*)::int as n
    from reached r
    cross join lateral (select x.list_id from public.list_members x where x.entity_id = r.entity_id and not x.excluded offset 0) lm
    where not exists (select 1 from public.list_tick_exceptions x where x.user_id = p_user_id and x.list_id = lm.list_id and x.entity_id = r.entity_id)
    group by 1, 2
  ),
  counted as materialized (
    select f.list_id, f.mode, f.n, z.members
    from fresh f join public.list_sizes z on z.list_id = f.list_id join public.lists vl on vl.id = f.list_id
    where vl.visibility <> 'private' or vl.owner_id is null or vl.owner_id = p_user_id
      or exists (select 1 from public.list_people lp where lp.list_id = vl.id and lp.user_id = p_user_id)
  ),
  gone as (
    delete from public.user_list_progress p where p.user_id = p_user_id
      and not exists (select 1 from counted c where c.list_id = p.list_id and c.mode = p.mode)
  )
  insert into public.user_list_progress as p (user_id, list_id, mode, logged_count, total_count, updated_at)
  select p_user_id, c.list_id, c.mode, c.n, c.members, now() from counted c
  on conflict (user_id, list_id, mode) do update
    set logged_count = excluded.logged_count, total_count = excluded.total_count, updated_at = excluded.updated_at
    where (p.logged_count, p.total_count) is distinct from (excluded.logged_count, excluded.total_count);
end $$;
