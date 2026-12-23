-- Loads that write only what changed, database changes that don't crawl, and the first page of very long lists.

-- 1. The places inside each other. Emptying and filling the whole table wrote a quarter of a million rows again on every
--    load, which kept the database busy for minutes. Now only the rows that differ are written.
create or replace function public.rebuild_containment_closure() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  drop table if exists pg_temp.fresh_closure;
  create temp table fresh_closure on commit drop as
  with recursive walk(anc, des, kind, depth) as (
    select parent_id, child_id, kind, 1 from public.containment_edges
    union all
    select e.parent_id, w.des, w.kind, w.depth + 1
    from walk w join public.containment_edges e on e.child_id = w.anc and e.kind = w.kind
    where w.depth < 20
  ),
  every as (
    select anc, des, kind, min(depth) as depth from walk group by anc, des, kind
    union all
    select id, id, 'geographic'::public.containment_kind, 0 from public.entities
  )
  select anc, des, kind, min(depth) as depth from every group by anc, des, kind;
  get diagnostics n = row_count;
  analyze pg_temp.fresh_closure;

  delete from public.containment_closure cc
  where not exists (select 1 from pg_temp.fresh_closure f where f.anc = cc.ancestor_id and f.des = cc.descendant_id and f.kind = cc.kind);
  insert into public.containment_closure as cc (ancestor_id, descendant_id, kind, depth)
  select f.anc, f.des, f.kind, f.depth from pg_temp.fresh_closure f
  left join public.containment_closure o on o.ancestor_id = f.anc and o.descendant_id = f.des and o.kind = f.kind
  where o.depth is distinct from f.depth
  on conflict (ancestor_id, descendant_id, kind) do update set depth = excluded.depth;
  drop table pg_temp.fresh_closure;
  return n;
end $$;

-- 2. The same for which list has something in which place. The rows come from the text there was.
do $$
declare d text := pg_get_functiondef('public.refresh_list_member_places()'::regprocedure); o text;
begin
  foreach o in array array[
    'delete from public.list_member_places;', 'insert into public.list_member_places (list_id, entity_id, place_id)',
    E'get diagnostics n = row_count;\n  delete from public.list_place_counts;', 'analyze public.list_place_counts;'] loop
    if position(o in d) = 0 then raise exception 'refresh_list_member_places() has changed, look at it again: %', o; end if;
  end loop;
  d := replace(d, 'declare n int;', 'declare n int; changed int; more int;');
  d := replace(d, 'delete from public.list_member_places;', 'drop table if exists pg_temp.fresh_places;');
  d := replace(d, 'insert into public.list_member_places (list_id, entity_id, place_id)', 'create temp table fresh_places(list_id, entity_id, place_id) on commit drop as');
  d := left(d, position('get diagnostics n = row_count;' in d) - 1) || $new$get diagnostics n = row_count;
  analyze pg_temp.fresh_places;
  delete from public.list_member_places p
  where not exists (select 1 from pg_temp.fresh_places f where f.list_id = p.list_id and f.place_id = p.place_id and f.entity_id = p.entity_id);
  get diagnostics changed = row_count;
  insert into public.list_member_places (list_id, entity_id, place_id)
  select f.list_id, f.entity_id, f.place_id from pg_temp.fresh_places f
  where not exists (select 1 from public.list_member_places p where p.list_id = f.list_id and p.place_id = f.place_id and p.entity_id = f.entity_id)
  on conflict do nothing;
  get diagnostics more = row_count;

  -- Counted again also when nothing changed, so this always puts a wrong count right.
  delete from public.list_place_counts c
  where not exists (select 1 from pg_temp.fresh_places f where f.list_id = c.list_id and f.place_id = c.place_id);
  insert into public.list_place_counts as c (list_id, place_id, members)
  select f.list_id, f.place_id, count(*)::int from pg_temp.fresh_places f group by 1, 2
  on conflict (list_id, place_id) do update set members = excluded.members where c.members <> excluded.members;
  drop table pg_temp.fresh_places;
  if changed + more > 0 then
    analyze public.list_member_places;
    analyze public.list_place_counts;
  end if;
  return n;
end $function$
$new$;
  execute d;
end $$;

-- 3. After a change of many things this trigger looks which of them moved to another category. Its plan was made for one
--    row, so with 40,000 rows it compared every old row with every new one and took minutes. Never that way again.
do $$
declare d text := pg_get_functiondef('public.move_locations()'::regprocedure);
  a text := 'select array_agg(n.id) filter (where not b.ticks_places)';
  z text := 'if off is null and back is null then return null; end if;';
begin
  if position(a in d) = 0 or position(z in d) = 0 then raise exception 'move_locations() has changed, look at it again'; end if;
  d := replace(d, a, E'perform set_config(\'enable_nestloop\', \'off\', true);\n  ' || a);
  d := replace(d, z, E'perform set_config(\'enable_nestloop\', was, true);\n  ' || z);
  d := replace(d, 'declare off bigint[]; back bigint[];', 'declare off bigint[]; back bigint[]; was text := current_setting(''enable_nestloop'');');
  if position('was text' in d) = 0 then raise exception 'move_locations() has changed, look at it again'; end if;
  execute d;
end $$;

-- 4. The first page of a very long list (McDonald's). my_list_page() reads and sorts every thing on the list, 41,000 of
--    them, to show a few. With p_only it looks at those things only; my_long_list_page() works out which ones.
--    Going through the names from A to Z starts at the right place only when it knows which categories are on the list:
--    list_types holds at least those. One too many does no harm, so nothing is ever taken out.
create index entities_type_order on public.entities (entity_type_id, sort_key, id);
create table public.list_types (
  list_id bigint not null references public.lists (id) on delete cascade,
  entity_type_id int not null references public.entity_types (id) on delete cascade,
  primary key (list_id, entity_type_id)
);
alter table public.list_types enable row level security;
revoke all on public.list_types from anon, authenticated;
grant select on public.list_types to anon, authenticated;
create policy "list types follow their list" on public.list_types for select to anon, authenticated using (list_id in (select l.id from public.lists l));

create function public.keep_list_types() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'entities' then
    insert into public.list_types (list_id, entity_type_id)
      select distinct lm.list_id, new.entity_type_id from public.list_members lm where lm.entity_id = new.id on conflict do nothing;
    return null;
  end if;
  insert into public.list_types (list_id, entity_type_id)
    select distinct c.list_id, e.entity_type_id from changed c join public.entities e on e.id = c.entity_id on conflict do nothing;
  return null;
end $$;
revoke all on function public.keep_list_types() from public, anon, authenticated;
create trigger list_types_added after insert on public.list_members referencing new table as changed for each statement execute function public.keep_list_types();
create trigger list_types_moved after update of entity_type_id on public.entities for each row
  when (old.entity_type_id is distinct from new.entity_type_id) execute function public.keep_list_types();
insert into public.list_types (list_id, entity_type_id)
  select distinct lm.list_id, e.entity_type_id from public.list_members lm join public.entities e on e.id = lm.entity_id;
do $$
declare d text := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,integer,integer,text)'::regprocedure); o text;
begin
  foreach o in array array['p_fact text DEFAULT NULL::text)', E'    from public.list_members lm\n    join public.entities e on e.id = lm.entity_id',
    'where pc.list_id = p_list_id and p_sort = ''logged'''] loop
    if position(o in d) = 0 then raise exception 'my_list_page() has changed, look at it again: %', o; end if;
  end loop;
  d := replace(d, 'p_fact text DEFAULT NULL::text)', 'p_fact text DEFAULT NULL::text, p_only bigint[] DEFAULT NULL::bigint[])');
  d := replace(d, E'    from public.list_members lm\n    join public.entities e on e.id = lm.entity_id', $new$    from (
      select a.* from public.list_members a where p_only is null and a.list_id = p_list_id
      union all
      select a.* from unnest(p_only) o(id) join public.list_members a on a.list_id = p_list_id and a.entity_id = o.id
    ) lm
    join public.entities e on e.id = lm.entity_id$new$);
  d := replace(d, 'where pc.list_id = p_list_id and p_sort = ''logged''', $new$where pc.list_id = p_list_id and p_sort = 'logged' and p_only is null
    union
    select o.id from unnest(p_only) o(id)
    where p_sort = 'logged' and exists (
      select 1 from public.list_member_places pc join r on r.entity_id = pc.place_id
      join public.entities pe on pe.id = pc.place_id
      join public.entity_types pt on pt.id = pe.entity_type_id and pt.key in ('country', 'territory')
      where pc.entity_id = o.id and pc.list_id = p_list_id)$new$);
  drop function public.my_list_page(bigint, bigint, text, text, text, integer, integer, text);
  execute d;
end $$;
revoke all on function public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[]) from public;
grant execute on function public.my_list_page(bigint, bigint, text, text, text, integer, integer, text, bigint[]) to anon, authenticated;

-- The same answer as my_list_page() without a filter or words, for the orders 'logged' and 'az', in a fraction of the time.
-- It doesn't say whether the list is ranked or has years (that needs all of it): those are null.
create function public.my_long_list_page(p_list_id bigint, p_part bigint default null, p_sort text default 'az', p_limit int default 16, p_offset int default 0)
-- A plan made for the lists and people at hand: the one Postgres makes for any of them is six times slower.
returns jsonb language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  want int := least(greatest(p_limit, 1), 500) + greatest(p_offset, 0);
  reached bigint[]; own bigint[]; been bigint[]; off bigint[]; top bigint[] := '{}'; rest bigint[] := '{}'; more bigint[];
  v_total int; v_done int; v_through int; v_near int := 0;
begin
  if p_sort not in ('logged', 'az') then raise exception 'Not this order' using errcode = '22023'; end if;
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
          where e.entity_type_id = ty.entity_type_id and e.id <> all (reached) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
            and exists (select 1 from public.list_member_places pc where pc.entity_id = e.id and pc.list_id = p_list_id and pc.place_id = any (been))
            and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id))
          order by e.sort_key, e.id limit want) e
          where ty.list_id = p_list_id order by e.sort_key, e.id limit want) x;
      elsif v_near > 0 then
        select array_agg(x.id) into more from (
          select e.id from (select distinct pc.entity_id from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = any (been)) n
          join public.entities e on e.id = n.entity_id
          where e.id <> all (reached) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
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
      where e.entity_type_id = ty.entity_type_id and e.id <> all (top) and exists (select 1 from public.list_members lm where lm.list_id = p_list_id and lm.entity_id = e.id and not lm.excluded)
        and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = e.id))
      order by e.sort_key, e.id limit want) e
      where ty.list_id = p_list_id order by e.sort_key, e.id limit want) x;
  end if;

  return public.my_list_page(p_list_id, p_part, 'all', p_sort, null, p_limit, p_offset, null, top || rest)
    || jsonb_build_object('total', coalesce(v_total, 0), 'matched', coalesce(v_total, 0), 'done', v_done, 'through', v_through, 'ranked', null, 'years', null,
      'rated', exists (select 1 from public.logs l left join public.entity_merges mg on mg.merged_id = l.entity_id and mg.unmerged_at is null
        where l.user_id = (select auth.uid()) and l.status = 'logged' and l.rating is not null and coalesce(mg.surviving_id, l.entity_id) = any (own)));
end $$;
revoke all on function public.my_long_list_page(bigint, bigint, text, int, int) from public;
grant execute on function public.my_long_list_page(bigint, bigint, text, int, int) to anon, authenticated;

-- 5. What somebody ticked on a list, as points. The still map of a list is the same for everybody (my_list_points() in the
--    shared cache); the app puts these on top of it, so nobody has to wait for thousands of points of their own.
create function public.my_ticked_points(p_list_id bigint, p_part bigint default null) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(
      round(((e.lng::double precision + 180) / 360 * 1000)::numeric, 2),
      round(((1 - ln(tan(pi() / 4 + radians(greatest(-82, least(82, e.lat::double precision))) / 2)) / pi()) / 2 * 1000)::numeric, 2))), '[]')
  from public.my_reached_entities() r
  cross join lateral (select m.entity_id from public.list_members m where m.list_id = p_list_id and m.entity_id = r.entity_id and not m.excluded offset 0) lm
  join public.entities e on e.id = lm.entity_id and e.lat is not null and e.lng is not null
  where not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list_id and x.entity_id = lm.entity_id)
    and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id))
$$;
revoke all on function public.my_ticked_points(bigint, bigint) from public, anon;
grant execute on function public.my_ticked_points(bigint, bigint) to authenticated;
