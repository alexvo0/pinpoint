-- Tested on a copy with 10,000 people and 780,000 logs. What broke first: the page of a list for somebody with thousands of logs
-- (1.8 s, McDonald's 2.5 s), and what friends did for somebody with many friends, which read every log those friends ever made.
-- The answers are the same.

-- What friends may see of somebody, newest first. Only for that: your own logs are found through logs_user_idx.
create index logs_user_newest on public.logs (user_id, created_at desc) where status = 'logged' and visibility <> 'private';

-- Your own logs, one row per thing. A function because it says how many rows to expect: from the plain query the database expected
-- a few, and then went through all of somebody's logs again for every thing on the list.
create function public.my_logs_by_thing()
returns table(entity_id bigint, logged boolean, wished boolean, rating smallint, last_at timestamptz, last_on date, logged_year integer)
language sql stable rows 1000 set search_path to ''
as $$
  select coalesce(mg.surviving_id, l.entity_id),
         bool_or(l.status = 'logged'), bool_or(l.status = 'wishlisted'),
         max(l.rating) filter (where l.status = 'logged'),
         max(l.created_at) filter (where l.status = 'logged'),
         max(l.occurred_on) filter (where l.status = 'logged'),
         (max(extract(year from l.occurred_on)) filter (where l.status = 'logged'))::int
  from public.logs l
  left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
  where l.user_id = (select auth.uid())
  group by 1
$$;
revoke execute on function public.my_logs_by_thing() from public;
grant execute on function public.my_logs_by_thing() to anon, authenticated;

-- Changed inside the functions as they are now, so other changes to them stay.
do $do$
declare d text; n text; own constant text := $t$exists (
      select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
      where l.user_id = (select auth.uid()) and l.status = 'logged' and coalesce(mg.surviving_id, l.entity_id) = lm.entity_id)$t$;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'my_list_page';
  n := regexp_replace(d, '  mine as \(\n    select coalesce\(mg\.surviving_id.*?group by 1\n  \),', E'  mine as (select * from public.my_logs_by_thing()),');
  if n = d then raise exception 'my_list_page() has changed'; end if;
  execute n;

  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'my_long_list_page';
  -- Once for all of them, instead of once for each thing.
  n := replace(d, own, 'lm.entity_id in (select b.entity_id from public.my_logs_by_thing() b where b.logged)');
  if n = d then raise exception 'my_long_list_page() has changed'; end if;
  execute n;
end $do$;

-- What friends logged. p_since: only what was added after it. p_in: only this thing and what is in it. Both cut the logs down
-- before anything else about them is looked up.
drop function public.friends_logs();
create function public.friends_logs(p_since timestamptz default '-infinity', p_in bigint default null)
returns table(friend uuid, thing bigint, rating smallint, day date, created_at timestamptz)
language sql stable security definer set search_path to ''
as $$
  with near as materialized (
    select l.user_id, coalesce(m.surviving_id, l.entity_id) as entity_id, l.rating, l.occurred_precision, l.occurred_on, l.created_at
    from public.friendships f
    cross join lateral (
      select x.user_id, x.entity_id, x.rating, x.occurred_precision, x.occurred_on, x.created_at from public.logs x
      where x.user_id = case when f.asker = (select auth.uid()) then f.asked else f.asker end
        and x.created_at > p_since and x.status = 'logged' and x.visibility <> 'private' offset 0) l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    where f.status = 'friends' and (select auth.uid()) in (f.asker, f.asked)
      and (p_in is null or exists (select 1 from public.containment_closure cc
        where cc.descendant_id = coalesce(m.surviving_id, l.entity_id) and cc.ancestor_id = p_in offset 0))
  )
  select s.user_id, s.entity_id, s.rating, case when s.occurred_precision <> 'unknown' then s.occurred_on end, s.created_at
  from near s
  where exists (select 1 from public.entities e where e.id = s.entity_id and e.status <> 'draft' offset 0)
    and not exists (
      select 1 from public.user_list_settings u
      join public.list_members lm on lm.list_id = u.list_id and lm.entity_id = s.entity_id and not lm.excluded
      where u.user_id = s.user_id and u.progress_hidden offset 0)
$$;
revoke execute on function public.friends_logs(timestamptz, bigint) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'thing_friends';
  n := replace(d, 'public.friends_logs()', 'public.friends_logs(p_in => p_id)');
  if n = d then raise exception 'thing_friends() has changed'; end if;
  execute n;
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'friends_newest';
  n := replace(d, 'public.friends_logs()', 'public.friends_logs(p_since => now() - interval ''60 days'')');
  if n = d then raise exception 'friends_newest() has changed'; end if;
  execute n;
end $do$;

-- How many people follow each list, without its maker. Counted from the index alone.
create or replace function public.list_follower_counts(p_list_ids bigint[])
returns table(list_id bigint, followers bigint)
language sql stable security definer set search_path to ''
as $$
  select c.list_id, c.n - c.own
  from (
    select l.id as list_id, (select count(*) from public.list_follows f where f.list_id = l.id) as n,
      (select count(*) from public.list_follows f where f.user_id = l.owner_id and f.list_id = l.id) as own
    from public.lists l where l.id = any (p_list_ids)) c
  where c.n > c.own
$$;
