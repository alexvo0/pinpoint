set lock_timeout = '8s';
-- Parts read stored counts: list_parts walked the closure for every member (2.5 s on McDonald's).
-- list_place_counts holds, per list, how many members sit in each place; refresh_list_member_places() fills it.
-- The part filters read list_member_places too, so a chip's number and the page it opens always agree.
create table if not exists public.list_place_counts (
  list_id bigint not null references public.lists(id) on delete cascade,
  place_id bigint not null references public.entities(id) on delete cascade,
  members int not null,
  primary key (list_id, place_id)
);
alter table public.list_place_counts enable row level security;
create policy "place counts follow their list" on public.list_place_counts for select to anon, authenticated
  using (exists (select 1 from public.lists l where l.id = list_place_counts.list_id));
grant select on public.list_place_counts to anon, authenticated;
revoke insert, update, delete, truncate on public.list_place_counts from anon, authenticated;

create or replace function public.refresh_list_member_places()
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare n int;
begin
  delete from public.list_member_places;
  insert into public.list_member_places (list_id, entity_id, place_id)
  with m as (select list_id, entity_id from public.list_members where excluded = false)
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0;
  get diagnostics n = row_count;
  delete from public.list_place_counts;
  insert into public.list_place_counts (list_id, place_id, members)
  select list_id, place_id, count(*)::int from public.list_member_places group by 1, 2;
  analyze public.list_member_places;
  analyze public.list_place_counts;
  return n;
end $function$;
revoke execute on function public.refresh_list_member_places() from public, anon, authenticated;

create or replace function public.list_parts(p_list_id bigint)
 returns table(entity_id bigint, name text, members integer, part_type text)
 language sql stable set search_path to ''
as $function$
  with anc as (
    select t.key as part_type, c.place_id as ancestor_id, c.members as n
    from public.list_place_counts c
    join public.entities a on a.id = c.place_id
    join public.entity_types t on t.id = a.entity_type_id and t.key in ('continent', 'country')
    where c.list_id = p_list_id
  ),
  pick as (
    select case when (select count(*) from anc where part_type = 'continent') >= 2 then 'continent' else 'country' end as k
  )
  select a.ancestor_id, e.canonical_name, a.n, a.part_type
  from anc a join pick on a.part_type = pick.k
  join public.entities e on e.id = a.ancestor_id
  where (select count(*) from public.list_members lm where lm.list_id = p_list_id and not lm.excluded) > 8
    and (select count(*) from anc, pick where anc.part_type = pick.k) between 2 and 60
  order by a.n desc, e.canonical_name
$function$;

do $$
declare f text; d text;
begin
  foreach f in array array['public.my_list_page(bigint,bigint,text,text,text,int,int)', 'public.my_list_points(bigint,bigint,int)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if strpos(d, 'exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p_part)') = 0 then
      raise exception '% has changed', f; end if;
    execute replace(d, 'exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p_part)',
      'exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = lm.entity_id)');
  end loop;
  d := pg_get_functiondef('public.my_lists_progress_in_parts(bigint[])'::regprocedure);
  if strpos(d, 'exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p.part_id)') = 0 then
    raise exception 'my_lists_progress_in_parts has changed'; end if;
  execute replace(d, 'exists (select 1 from public.containment_closure pc where pc.descendant_id = lm.entity_id and pc.ancestor_id = p.part_id)',
    'exists (select 1 from public.list_member_places pc where pc.list_id = lm.list_id and pc.place_id = p.part_id and pc.entity_id = lm.entity_id)');
end $$;

insert into public.list_place_counts (list_id, place_id, members)
select list_id, place_id, count(*)::int from public.list_member_places group by 1, 2
on conflict (list_id, place_id) do update set members = excluded.members;
