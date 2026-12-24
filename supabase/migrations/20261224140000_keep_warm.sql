-- The database slowed down to a crawl whenever nobody had used the app for a few minutes (measured on 24 December 2026: the first
-- read of a table took 30 to 65 times as long as the next, with every page in Postgres's own memory). The machine has little memory
-- and puts what lies idle on disk.
set local lock_timeout = '3s';

-- 1. Read the tables and indexes that every page needs, so that they stay in memory. Reads only, a fraction of a second.
create function public.keep_warm() returns void
language plpgsql set search_path = '' set max_parallel_workers_per_gather = 0 set jit = off set statement_timeout = '20s'
  set enable_seqscan = on set enable_bitmapscan = off set enable_indexonlyscan = off set enable_sort = on as $$
declare what text; begin
  foreach what in array array['entities', 'containment_closure', 'list_member_places', 'list_members', 'list_place_counts', 'list_sizes', 'lists',
    'list_follows', 'list_part_choices', 'user_list_settings', 'entity_types', 'entity_locations', 'entity_images', 'themes', 'entity_type_themes',
    'profiles', 'friendships', 'logs', 'notices'] loop
    execute format('select count(*) from public.%I', what);
  end loop;
  -- In the order of an index and without sorting, so it is the index that gets read.
  perform set_config('enable_indexonlyscan', 'on', true), set_config('enable_seqscan', 'off', true), set_config('enable_sort', 'off', true);
  foreach what in array array[
    'select id from public.entities order by id',
    'select year_num from public.entities order by id',
    'select sort_key from public.entities order by entity_type_id, sort_key, id',
    'select name_key from public.entities order by name_key using operator(pg_catalog.~<~)',
    'select ancestor_id from public.containment_closure order by ancestor_id, descendant_id, kind',
    'select descendant_id from public.containment_closure order by descendant_id, kind',
    'select place_id from public.list_member_places order by list_id, place_id, entity_id',
    'select entity_id from public.list_member_places order by entity_id',
    'select entity_id from public.list_members order by list_id, entity_id',
    'select entity_id from public.list_members where not excluded order by list_id, entity_id',
    'select entity_id from public.list_members order by entity_id',
    'select place_id from public.list_place_counts order by list_id, place_id'] loop
    execute 'select count(*) from (' || what || ') x';
  end loop;
end $$;
revoke all on function public.keep_warm() from public, anon, authenticated;

-- Every thirty seconds, by the database itself. Measured live: after 20 to 50 seconds a table is still (nearly) as fast as right
-- after reading it, after two minutes everything is gone again (39 ms became 1,058). A test database doesn't have pg_cron and does without.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') and current_setting('shared_preload_libraries') like '%pg_cron%' then
    create extension if not exists pg_cron;
    perform cron.schedule('keep-warm', '30 seconds', 'select public.keep_warm()');
    -- It writes down every run; a day of that is plenty.
    perform cron.schedule('keep-warm-tidy', '17 3 * * *', 'delete from cron.job_run_details where end_time < now() - make_interval(days => 1)');
  end if;
end $$;

-- 2. McDonald's, for somebody who has been to many countries: reading and sorting 26,000 names became reading about fifty.
--    The same answers.
create or replace function public.my_long_list_page(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'az'::text, p_limit integer DEFAULT 16, p_offset integer DEFAULT 0, p_filter text DEFAULT 'all'::text, p_q text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $$
declare
  want int := least(greatest(p_limit, 1), 500) + greatest(p_offset, 0);
  reached bigint[]; own bigint[]; been bigint[]; off bigint[]; top bigint[] := '{}'; rest bigint[] := '{}'; more bigint[];
  v_total int; v_done int; v_through int; v_near int := 0; word text := nullif(public.f_unaccent(trim(coalesce(p_q, ''))), ''); few bigint[]; found bigint[]; page jsonb; skip bigint[] := '{}';
begin
  -- What this can't do faster: another order over everything, one letter, or words that half the list has.
  if word is not null then
    if length(word) < 2 then return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset); end if;
    found := array(select c from public.search_candidates(p_q) c);
    -- The name search stops at four thousand: there may be more, so count them all the slow way.
    if cardinality(found) >= 4000 then return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset); end if;
    select coalesce(array_agg(m.entity_id), '{}') into few from public.list_members m
      where m.list_id = p_list_id and m.entity_id in (
        select unnest(found)
        union
        select pc.entity_id from public.list_member_places pc join public.entities pe on pe.id = pc.place_id
        where pc.list_id = p_list_id and pe.name_key ~>=~ word and pe.name_key ~<~ (word || chr(1114111)));
    if cardinality(few) >= 4000 then return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset); end if;
  elsif p_filter not in ('logged', 'through', 'later') and p_sort not in ('logged', 'az', 'stars') then
    return public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset);
  end if;
  if p_part is null then select s.members into v_total from public.list_sizes s where s.list_id = p_list_id;
  else select c.members into v_total from public.list_place_counts c where c.list_id = p_list_id and c.place_id = p_part; end if;

  select coalesce(array_agg(lm.entity_id), '{}'), coalesce(array_agg(lm.entity_id) filter (where exists (
      select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
      where l.user_id = (select auth.uid()) and l.status = 'logged' and coalesce(mg.surviving_id, l.entity_id) = lm.entity_id)), '{}')
    into reached, own
    -- offset 0: looks the few things you reached up on the list, instead of reading the list.
    from public.my_reached_entities() r cross join lateral (
      select m.entity_id from public.list_members m join public.entities e on e.id = m.entity_id
      where m.list_id = p_list_id and m.entity_id = r.entity_id and not m.excluded offset 0) lm
    where p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id);
  select coalesce(array_agg(x.entity_id), '{}') into off from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id;
  select count(*), count(*) filter (where id <> all (own)) into v_done, v_through from unnest(reached) id where id <> all (off);

  if word is null and p_filter in ('logged', 'through') then few := reached;
  elsif word is null and p_filter = 'later' then
    select coalesce(array_agg(distinct coalesce(mg.surviving_id, l.entity_id)), '{}') into few
      from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
      where l.user_id = (select auth.uid()) and l.status = 'wishlisted';
  end if;
  -- Few enough to look at all of them: what you typed, ticked or saved.
  if few is not null then
    page := public.my_list_page(p_list_id, p_part, p_filter, p_sort, p_q, p_limit, p_offset, null, few);
    return page || jsonb_build_object('total', coalesce(v_total, 0), 'done', v_done, 'through', v_through, 'ranked', null, 'years', null,
      'rated', exists (select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
        where l.user_id = (select auth.uid()) and l.status = 'logged' and l.rating is not null and coalesce(mg.surviving_id, l.entity_id) = any (own)));
  end if;

  -- What is still open: as below, without the ticked ones. What you unticked on this list is open again.
  if p_filter = 'notyet' then
    skip := array(select id from unnest(reached) id where id <> all (off));
    reached := array(select id from unnest(reached) id where id = any (off));
    want := want + cardinality(reached);
  end if;
  if p_sort = 'stars' then top := reached; end if;
  if p_sort = 'logged' then
    top := reached;
    -- Then things in the countries you have been to.
    select coalesce(array_agg(e.id), '{}') into been from public.my_reached_entities() r join public.entities e on e.id = r.entity_id
      join public.entity_types t on t.id = e.entity_type_id and t.key in ('country', 'territory');
    if cardinality(reached) < want and cardinality(been) > 0 then
      select coalesce(sum(c.members), 0) into v_near from public.list_place_counts c where c.list_id = p_list_id and c.place_id = any (been);
      if p_part is not null and coalesce(v_total, 0) <= 5000 then
        -- A small part: look at everything in it.
        select array_agg(x.id) into more from (
          select e.id from public.list_member_places n join public.entities e on e.id = n.entity_id
          where n.list_id = p_list_id and n.place_id = p_part and e.id <> all (reached) and e.id <> all (skip)
            and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
            and exists (select 1 from public.list_member_places pc where pc.entity_id = e.id and pc.list_id = p_list_id and pc.place_id = any (been))
          order by e.sort_key, e.id limit want) x;
      elsif v_near > 5000 then
        -- Many: go through the names from A to Z until there are enough. "offset 0" keeps each test per name: without it
        -- the database may read and sort all of them first, which it did for somebody who has been to many countries.
        select array_agg(x.id) into more from (
          select e.id, e.sort_key from public.list_types ty cross join lateral (
          select e.id, e.sort_key from public.entities e
          where e.entity_type_id = ty.entity_type_id and e.id <> all (reached) and e.id <> all (skip) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded offset 0)
            and exists (select 1 from public.list_member_places pc where pc.entity_id = e.id and pc.list_id = p_list_id and pc.place_id = any (been) offset 0)
            and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id offset 0))
          order by e.sort_key, e.id limit want) e
          where ty.list_id = p_list_id order by e.sort_key, e.id limit want) x;
      elsif v_near > 0 then
        select array_agg(x.id) into more from (
          select e.id from (select distinct pc.entity_id from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = any (been)) n
          join public.entities e on e.id = n.entity_id
          where e.id <> all (reached) and e.id <> all (skip) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
            and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id))
          order by e.sort_key, e.id limit want) x;
      end if;
      top := top || coalesce(more, '{}');
    end if;
  end if;

  if cardinality(top) < want and p_part is not null and coalesce(v_total, 0) <= 5000 then
    select coalesce(array_agg(x.id), '{}') into rest from (
      select e.id from public.list_member_places n join public.entities e on e.id = n.entity_id
      where n.list_id = p_list_id and n.place_id = p_part and e.id <> all (top) and e.id <> all (skip)
        and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
      order by e.sort_key, e.id limit want) x;
  elsif cardinality(top) < want then
    select coalesce(array_agg(x.id), '{}') into rest from (
      select e.id from public.list_types ty cross join lateral (
      select e.id, e.sort_key from public.entities e
      where e.entity_type_id = ty.entity_type_id and e.id <> all (top) and e.id <> all (skip) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded offset 0)
        and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id offset 0))
      order by e.sort_key, e.id limit want) e
      where ty.list_id = p_list_id order by e.sort_key, e.id limit want) x;
  end if;

  return public.my_list_page(p_list_id, p_part, p_filter, p_sort, null, p_limit, p_offset, null, top || rest)
    || jsonb_build_object('total', coalesce(v_total, 0), 'matched', coalesce(v_total, 0) - case when p_filter = 'notyet' then v_done else 0 end, 'done', v_done, 'through', v_through, 'ranked', null, 'years', null,
      'rated', exists (select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
        where l.user_id = (select auth.uid()) and l.status = 'logged' and l.rating is not null and coalesce(mg.surviving_id, l.entity_id) = any (own)));
end $$;
-- 3. The parts on top of a list: looks up what you ticked instead of reading every place of the list. The same answers.
CREATE OR REPLACE FUNCTION public.my_part_pills(p_list bigint, p_city bigint DEFAULT NULL::bigint)
 RETURNS TABLE(entity_id bigint, name text, part_type text, members integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
    -- offset 0: looks up the few things you reached, instead of reading every place of the list.
    cross join lateral (select m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id and m.list_id = p_list offset 0) pc
    where exists (select 1 from public.list_members lm where lm.list_id = p_list and lm.entity_id = pc.entity_id and not lm.excluded offset 0)
      and not exists (select 1 from public.list_tick_exceptions x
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
$function$;
