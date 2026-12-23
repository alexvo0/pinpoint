set lock_timeout = '8s';
-- Pages were slow because the database misjudged its own row rules. For "status <> 'draft'" and "visibility <> 'private'"
-- it may not look at the statistics (the operator is not leakproof) and guesses that few rows or none pass, so it picks
-- plans for a handful of rows and walks 40,000 of them one by one. The same rule written with NULLIF gets a fair guess.
-- Only the wording changes, whatever else the rule says by now: nobody sees more or less than before.
do $$
declare p record; v_new text;
begin
  for p in
    select tablename, policyname, qual from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and (tablename, policyname) in (('entities', 'entities are public'), ('lists', 'lists readable'))
  loop
    v_new := replace(replace(p.qual,
      '(status <> ''draft''::entity_status)', '(nullif(status, ''draft''::public.entity_status) is not null)'),
      '(visibility <> ''private''::list_visibility)', '(nullif(visibility, ''private''::public.list_visibility) is not null)');
    if v_new = p.qual and p.qual not ilike '%nullif%' then raise exception 'rule on % is not what this expects: %', p.tablename, p.qual; end if;
    execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename, v_new);
  end loop;
end $$;

-- These rules looked the list up once per row: 40,000 times for McDonald's. Now the lists you may see are read once.
alter policy "members follow their list" on public.list_members using (list_id in (select l.id from public.lists l));
alter policy "places follow their list" on public.list_member_places using (list_id in (select l.id from public.lists l));
alter policy "place counts follow their list" on public.list_place_counts using (list_id in (select l.id from public.lists l));

-- How many things each list has, kept up to date, so nothing has to count 40,000 rows to say "12 of 41,167".
create table public.list_sizes (
  list_id bigint primary key references public.lists(id) on delete cascade,
  members integer not null
);
comment on table public.list_sizes is 'Things on each list, without the excluded ones. Kept by triggers on list_members; the count per part is in list_place_counts.';
alter table public.list_sizes enable row level security;
create policy "sizes follow their list" on public.list_sizes for select to anon, authenticated
  using (list_id in (select l.id from public.lists l));
revoke all on public.list_sizes from anon, authenticated;
grant select on public.list_sizes to anon, authenticated;

create or replace function public.count_list_sizes(p_lists bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- The row is locked before counting, so two changes to one list at the same time can't miss each other.
  insert into public.list_sizes (list_id, members)
    select l.id, 0 from public.lists l where l.id = any (p_lists) order by l.id
    on conflict (list_id) do update set members = public.list_sizes.members;
  update public.list_sizes s
    set members = (select count(*) from public.list_members m where m.list_id = s.list_id and not m.excluded)
    where s.list_id = any (p_lists);
end $$;
revoke execute on function public.count_list_sizes(bigint[]) from public, anon, authenticated;

create or replace function public.list_size_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.count_list_sizes(array(select distinct c.list_id from changed c));
  return null;
end $$;
revoke execute on function public.list_size_changed() from public, anon, authenticated;
create trigger list_sizes_added after insert on public.list_members referencing new table as changed
  for each statement execute function public.list_size_changed();
create trigger list_sizes_updated after update on public.list_members referencing new table as changed
  for each statement execute function public.list_size_changed();
create trigger list_sizes_removed after delete on public.list_members referencing old table as changed
  for each statement execute function public.list_size_changed();
select public.count_list_sizes(array(select id from public.lists));
analyze public.list_sizes;

-- A person reaches hundreds of things, not the thousand the database assumes.
alter function public.my_reached_entities() rows 200;

-- My progress, starting from what I reached: a list of 40,000 things costs no more than one of 10.
create or replace function public.my_lists_progress_in_parts(p_list_ids bigint[])
returns table(list_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  -- Kept apart and with "offset 0", so that the lists are looked up per thing reached and never read whole.
  with mine as materialized (
    select lm.list_id, r.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id from public.list_members m where m.entity_id = r.entity_id and not m.excluded offset 0) lm
  ),
  hit as (
    select m.list_id, count(*)::int as n
    from mine m
    where m.list_id = any (p_list_ids)
      and not exists (select 1 from public.list_tick_exceptions x
                      where x.user_id = (select auth.uid()) and x.list_id = m.list_id and x.entity_id = m.entity_id)
    group by m.list_id
  )
  select z.list_id, coalesce(h.n, 0), z.members
  from public.list_sizes z
  left join hit h on h.list_id = z.list_id
  where z.list_id = any (p_list_ids) and z.members > 0
$$;

-- The same for every list I follow, in one call: Home asks for it together with the names.
create or replace function public.my_followed_progress()
returns table(list_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  select p.list_id, p.done, p.total
  from public.my_lists_progress_in_parts(array(select f.list_id from public.list_follows f where f.user_id = (select auth.uid()))) p
$$;
revoke execute on function public.my_followed_progress() from public, anon;
grant execute on function public.my_followed_progress() to authenticated;

-- Lists a thing counts for: itself or anything that contains it is on them.
create or replace function public.thing_lists(p_id bigint)
returns setof bigint
language sql stable set search_path to ''
as $$
  select distinct lm.list_id
  from public.containment_closure cc
  join public.list_members lm on lm.entity_id = cc.ancestor_id and not lm.excluded
  where cc.descendant_id = p_id
$$;
revoke execute on function public.thing_lists(bigint) from public;
grant execute on function public.thing_lists(bigint) to anon, authenticated;

-- My progress on every list where something of mine counts, for Explore: no need to name 300 lists.
create or replace function public.my_lists_reached()
returns table(list_id bigint, done integer, total integer)
language sql stable set search_path to ''
as $$
  select p.list_id, p.done, p.total
  from public.my_lists_progress_in_parts(array(
    select distinct lm.list_id from public.my_reached_entities() r
    join public.list_members lm on lm.entity_id = r.entity_id and not lm.excluded)) p
  where p.done > 0
$$;
revoke execute on function public.my_lists_reached() from public, anon;
grant execute on function public.my_lists_reached() to authenticated;

-- The lines below every list I follow, so Home can ask for them together with the names.
create or replace function public.my_followed_lines()
returns table(list_id bigint, part_id bigint, name text, code text, done integer, total integer)
language sql stable set search_path to ''
as $$
  select * from public.my_list_lines(array(select f.list_id from public.list_follows f where f.user_id = (select auth.uid())))
$$;
revoke execute on function public.my_followed_lines() from public, anon;
grant execute on function public.my_followed_lines() to authenticated;

-- The two functions that count parts look places up per thing reached as well.
-- "A place that holds the whole list is no part of it" is now a look at the size of the list.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$ begin
  perform pg_temp.patch(f, 'join public.list_member_places pc on pc.entity_id = r.entity_id',
    'cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) pc')
  from unnest(array['public.my_list_lines(bigint[])', 'public.my_parts_progress(bigint[],bigint[])']::regprocedure[]) f;
  perform pg_temp.patch('public.my_list_lines(bigint[])', '    -- A place that holds the whole list is no part of it. This stops at the first thing elsewhere, so it is quick on long lists.
    where exists (select 1 from public.list_members lm where lm.list_id = h.list_id and not lm.excluded
                  and not exists (select 1 from public.list_member_places p
                                  where p.list_id = h.list_id and p.place_id = h.place_id and p.entity_id = lm.entity_id))',
    '    -- A place that holds the whole list is no part of it.
    join public.list_sizes z on z.list_id = h.list_id and c.members < z.members');
  perform pg_temp.patch('public.search_list_parts(text,integer)', '  size as materialized (
    select f.list_id, (select count(*) from public.list_members lm where lm.list_id = f.list_id and not lm.excluded) as n
    from (select distinct found.list_id from found) f
  )', '  size as (select z.list_id, z.members as n from public.list_sizes z)');
  -- "In itself or where its parts are" in one condition made the database compare every place in every country with
  -- each of your logs. First the spots, then the countries of each.
  perform pg_temp.patch('public.my_logs_page(text,text,text,integer,integer,text)',
    '    from (select distinct entity_id from base) b
    join public.containment_closure g on g.kind = ''geographic'' and (g.descendant_id = b.entity_id or g.descendant_id in (
      select p.descendant_id from public.containment_closure p where p.ancestor_id = b.entity_id and p.kind = ''component'' and p.depth > 0))
    join public.entities c on c.id = g.ancestor_id',
    '    from (
      select o.entity_id, o.entity_id as spot from base o
      union
      select o.entity_id, p.descendant_id from (select distinct entity_id from base) o
      cross join lateral (select q.descendant_id from public.containment_closure q
        where q.ancestor_id = o.entity_id and q.kind = ''component'' and q.depth > 0 offset 0) p
    ) b
    cross join lateral (select q.ancestor_id from public.containment_closure q
      where q.descendant_id = b.spot and q.kind = ''geographic'' offset 0) g
    join public.entities c on c.id = g.ancestor_id');
end $$;
drop function pg_temp.patch(regprocedure, text, text);
