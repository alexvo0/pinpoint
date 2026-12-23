-- Nightly review of 24 December 2026.
-- 1. Very long lists (McDonald's): filters, the order by rating and words typed used to read all 41,000 things each time.
--    my_long_list_page() now does those as well. The same answer as my_list_page(), ranked and years aside.
set local lock_timeout = '3s';
drop function public.my_long_list_page(bigint, bigint, text, int, int);
create function public.my_long_list_page(p_list_id bigint, p_part bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'az'::text, p_limit integer DEFAULT 16, p_offset integer DEFAULT 0, p_filter text DEFAULT 'all'::text, p_q text DEFAULT NULL::text)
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
      if v_near > 5000 then
        -- Many: go through the names from A to Z until there are enough.
        select array_agg(x.id) into more from (
          select e.id, e.sort_key from public.list_types ty cross join lateral (
          select e.id, e.sort_key from public.entities e
          where e.entity_type_id = ty.entity_type_id and e.id <> all (reached) and e.id <> all (skip) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
            and exists (select 1 from public.list_member_places pc where pc.entity_id = e.id and pc.list_id = p_list_id and pc.place_id = any (been))
            and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id))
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

  if cardinality(top) < want then
    select coalesce(array_agg(x.id), '{}') into rest from (
      select e.id from public.list_types ty cross join lateral (
      select e.id, e.sort_key from public.entities e
      where e.entity_type_id = ty.entity_type_id and e.id <> all (top) and e.id <> all (skip) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
        and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id))
      order by e.sort_key, e.id limit want) e
      where ty.list_id = p_list_id order by e.sort_key, e.id limit want) x;
  end if;

  return public.my_list_page(p_list_id, p_part, p_filter, p_sort, null, p_limit, p_offset, null, top || rest)
    || jsonb_build_object('total', coalesce(v_total, 0), 'matched', coalesce(v_total, 0) - case when p_filter = 'notyet' then v_done else 0 end, 'done', v_done, 'through', v_through, 'ranked', null, 'years', null,
      'rated', exists (select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
        where l.user_id = (select auth.uid()) and l.status = 'logged' and l.rating is not null and coalesce(mg.surviving_id, l.entity_id) = any (own)));
end $$;
revoke all on function public.my_long_list_page(bigint, bigint, text, int, int, text, text) from public;
grant execute on function public.my_long_list_page(bigint, bigint, text, int, int, text, text) to anon, authenticated;

-- 2. What the page of a list has to know first: how long it is, and whether it has an order or years. This read and sorted the
--    whole list, which after a quiet night took longer than the three seconds a visitor without an account gets.
--    Of a very long list, two thousand things say enough about the years.
create function public.list_basics(p_list bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('total', coalesce((select z.members from public.list_sizes z where z.list_id = p_list), 0),
    'ranked', exists (select 1 from public.list_members m where m.list_id = p_list and not m.excluded and m.rank is not null),
    'years', (select count(e.year_num) > count(*) / 2 from (
      select m.entity_id from public.list_members m where m.list_id = p_list and not m.excluded limit 2000) x join public.entities e on e.id = x.entity_id))
$$;
revoke all on function public.list_basics(bigint) from public;
grant execute on function public.list_basics(bigint) to anon, authenticated;
