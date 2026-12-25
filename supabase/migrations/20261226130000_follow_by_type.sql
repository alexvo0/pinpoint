-- Following a part of a list by its type: only the Ferraris, only indoor karting, only art museums (Alex, 25 December 2026).
-- A type is a part like a place is: it has a number, its things stand in list_member_places and its size in list_place_counts.
-- So whatever counts, follows or shows a part by its number works for both. What differs is the name, in category_types.
set lock_timeout = '8s';

-- Per category which facts give parts, what a part is called on its own, and which answers may be followed (empty: all).
alter table public.category_facts
  add column own_name text not null default '{}' check (own_name like '%{}%'),
  add column follow_only text[];
comment on column public.category_facts.own_name is 'What a followed part is called, with its name in place of the braces: "{} cars".';
comment on column public.category_facts.follow_only is 'Only these answers can be followed; the others only filter, because we know too few of them.';

insert into public.category_facts (entity_type_id, key, own_name)
  select t.id, v.fact, v.own from public.entity_types t
  join (values ('car', 'make', '{} cars'), ('lego_set', 'group', 'LEGO {}'), ('museum', 'museum_type', '{} museums')) v(type, fact, own) on v.type = t.key
  on conflict do nothing;
update public.category_facts f set own_name = '{} karting tracks', follow_only = '{indoor}'
  from public.entity_types t where t.id = f.entity_type_id and t.key = 'karting_track' and f.key = 'setting';

-- One row per answer in a category. The numbers start far above those of things, so a part is never both.
create sequence public.category_types_id start 1000000000000;
create table public.category_types (
  id bigint primary key default nextval('public.category_types_id'),
  entity_type_id integer not null,
  key text not null,
  -- Without regard to capitals; how the address and fact_matches() write it.
  value text not null,
  name text not null,
  name_key text generated always as (public.f_unaccent(name)) stored,
  -- Only where the pattern of the category doesn't read well: "Ship museums".
  own_name text,
  unique (entity_type_id, key, value),
  foreign key (entity_type_id, key) references public.category_facts (entity_type_id, key) on delete cascade
);
alter sequence public.category_types_id owned by public.category_types.id;
alter table public.category_types enable row level security;
create policy "types are public" on public.category_types for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.category_types from anon, authenticated;
revoke all on sequence public.category_types_id from anon, authenticated;
grant select on public.category_types to anon, authenticated;

-- A part is a place or a type now. What the foreign keys did when a place goes, a trigger does.
alter table public.list_member_places drop constraint list_member_places_place_id_fkey;
alter table public.list_place_counts drop constraint list_place_counts_place_id_fkey;
alter table public.list_part_choices drop constraint list_part_choices_part_id_fkey;
create function public.parts_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_member_places p using gone g where p.place_id = g.id;
  delete from public.list_place_counts p using gone g where p.place_id = g.id;
  delete from public.list_part_choices p using gone g where p.part_id = g.id;
  return null;
end $$;
revoke execute on function public.parts_gone() from public, anon, authenticated;
create trigger parts_gone after delete on public.entities referencing old table as gone for each statement execute function public.parts_gone();
create trigger parts_gone after delete on public.category_types referencing old table as gone for each statement execute function public.parts_gone();

-- What any part is called. fact: 'make:ferrari', only for a type; own: its name without the list ("Ferrari cars").
create view public.part_names with (security_invoker = true) as
  select e.id, e.canonical_name as name, case when t.key in ('country', 'territory') then e.natural_key end as code, null::text as fact, null::text as own
  from public.entities e join public.entity_types t on t.id = e.entity_type_id
  union all
  select c.id, c.name, null, c.key || ':' || c.value, coalesce(c.own_name, replace(f.own_name, '{}', c.name))
  from public.category_types c join public.category_facts f on f.entity_type_id = c.entity_type_id and f.key = c.key;
revoke all on public.part_names from anon, authenticated;
grant select on public.part_names to anon, authenticated;

-- What the things on each list say, by the facts of the category of that list, and the type that goes with it. Functions and
-- not views: PostgREST takes a view over these tables for a second way from a thing to its category, and then refuses
-- entities(entity_types(...)) everywhere. Without "set", so that the planner sees through them. Only the functions below use them.
create function public.list_facts_of() returns table (list_id bigint, entity_id bigint, entity_type_id integer, key text, name text)
language sql stable as $$
  select m.list_id, m.entity_id, f.entity_type_id, f.key, trim(e.attributes ->> f.key)
  from public.category_facts f
  join public.catalogues c on c.entity_type_id = f.entity_type_id
  join public.lists l on l.catalogue_id = c.id
  join public.list_members m on m.list_id = l.id and not m.excluded
  join public.entities e on e.id = m.entity_id
  where trim(e.attributes ->> f.key) <> ''
$$;
create function public.list_types_of() returns table (list_id bigint, entity_id bigint, part_id bigint)
language sql stable as $$
  select o.list_id, o.entity_id, t.id
  from public.list_facts_of() o join public.category_types t on t.entity_type_id = o.entity_type_id and t.key = o.key and t.value = lower(o.name)
$$;
revoke execute on function public.list_facts_of(), public.list_types_of() from public, anon, authenticated;

-- Answers we didn't have yet, from these things or (null) from all of them.
create function public.note_types(p_ids bigint[]) returns void language sql security definer set search_path = '' as $$
  insert into public.category_types (entity_type_id, key, value, name)
  select x.entity_type_id, x.key, x.value, x.name from (
    select o.entity_type_id, o.key, lower(o.name) as value, min(upper(left(o.name, 1)) || substr(o.name, 2)) as name
    from public.list_facts_of() o where p_ids is null or o.entity_id = any (p_ids)
    group by 1, 2, 3) x
  where not exists (select 1 from public.category_types t where t.entity_type_id = x.entity_type_id and t.key = x.key and t.value = x.value)
  on conflict do nothing
$$;
revoke execute on function public.note_types(bigint[]) from public, anon, authenticated;

-- A fact that changed moves its thing to another type. Places have nothing to do with it, so only the types are done again.
create function public.refresh_types(p_ids bigint[]) returns void language plpgsql security definer set search_path = '' as $$
declare v_lists bigint[]; v_parts bigint[];
begin
  perform public.note_types(p_ids);
  with gone as (delete from public.list_member_places p using public.category_types t
      where p.entity_id = any (p_ids) and p.place_id = t.id returning p.list_id, p.place_id)
  select array_agg(distinct list_id), array_agg(distinct place_id) into v_lists, v_parts from gone;
  insert into public.list_member_places (list_id, entity_id, place_id)
    select t.list_id, t.entity_id, t.part_id from public.list_types_of() t where t.entity_id = any (p_ids);
  select array_agg(distinct list_id), array_agg(distinct place_id) into v_lists, v_parts from (
    select unnest(v_lists) as list_id, null::bigint as place_id union all select null, unnest(v_parts)
    union all select p.list_id, p.place_id from public.list_member_places p join public.category_types t on t.id = p.place_id where p.entity_id = any (p_ids)) s;
  delete from public.list_place_counts where list_id = any (v_lists) and place_id = any (v_parts);
  insert into public.list_place_counts (list_id, place_id, members)
    select list_id, place_id, count(*)::int from public.list_member_places where list_id = any (v_lists) and place_id = any (v_parts) group by 1, 2;
end $$;
revoke execute on function public.refresh_types(bigint[]) from public, anon, authenticated;

create function public.types_follow() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  select array_agg(distinct n.id) into v_ids from new_rows n join old_rows o on o.id = n.id
    where n.attributes is distinct from o.attributes
      and exists (select 1 from public.category_facts f where f.entity_type_id = n.entity_type_id and n.attributes ->> f.key is distinct from o.attributes ->> f.key);
  if v_ids is not null then perform public.refresh_types(v_ids); end if;
  return null;
end $$;
revoke execute on function public.types_follow() from public, anon, authenticated;
create trigger types_follow after update on public.entities referencing old table as old_rows new table as new_rows
  for each statement execute function public.types_follow();

-- The three that fill the places of lists take the types along.
CREATE OR REPLACE FUNCTION public.refresh_list(p_list bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.note_types(array(select entity_id from public.list_members where list_id = p_list and not excluded));
  delete from public.list_member_places where list_id = p_list;
  insert into public.list_member_places (list_id, entity_id, place_id)
  with m as (select list_id, entity_id from public.list_members where not excluded and list_id = p_list)
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0
  union
  select m.list_id, m.entity_id, cl.ancestor_id
  from m
  join public.entity_locations el on el.entity_id = m.entity_id
  join public.containment_closure cl on cl.descendant_id = el.place_id and cl.kind = 'geographic'
  union
  select t.list_id, t.entity_id, t.part_id from public.list_types_of() t where t.list_id = p_list;
  delete from public.list_place_counts where list_id = p_list;
  insert into public.list_place_counts (list_id, place_id, members)
    select list_id, place_id, count(*)::int from public.list_member_places where list_id = p_list group by 1, 2;

  -- Same counting as recompute_user_progress(), for everyone at once. A private list only counts for its maker.
  delete from public.user_list_progress where list_id = p_list;
  insert into public.user_list_progress (user_id, list_id, mode, logged_count, total_count, updated_at)
  select g.user_id, p_list, g.mode, count(distinct lm.entity_id)::int,
    (select count(*)::int from public.list_members t where t.list_id = p_list and not t.excluded), now()
  from public.list_members lm
  join public.lists l on l.id = lm.list_id
  join public.containment_closure cc on cc.ancestor_id = lm.entity_id
  join (select o.user_id, o.mode, o.entity_id from public.log_reach o where o.status = 'logged') g on g.entity_id = cc.descendant_id
  where lm.list_id = p_list and not lm.excluded
    and (l.visibility <> 'private' or l.owner_id is null or l.owner_id = g.user_id or exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = g.user_id))
    and not exists (select 1 from public.list_tick_exceptions x where x.user_id = g.user_id and x.list_id = p_list and x.entity_id = lm.entity_id)
  group by g.user_id, g.mode;
end $function$;

CREATE OR REPLACE FUNCTION public.refresh_entities(p_ids bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_all bigint[]; v_members bigint[]; v_lists bigint[]; v_places bigint[];
begin
  select array_agg(distinct x) into v_all from (
    select unnest(p_ids) as x
    union select descendant_id from public.containment_closure where ancestor_id = any(p_ids)
  ) s;
  delete from public.containment_closure where descendant_id = any(v_all);
  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth)
  with recursive walk(anc, des, kind, depth) as (
    select parent_id, child_id, kind, 1 from public.containment_edges where child_id = any(v_all)
    union all
    select e.parent_id, w.des, w.kind, w.depth + 1
    from walk w join public.containment_edges e on e.child_id = w.anc and e.kind = w.kind
    where w.depth < 20
  )
  select anc, des, kind, min(depth) from walk group by anc, des, kind
  union all
  select id, id, 'geographic'::public.containment_kind, 0 from public.entities where id = any(v_all);

  -- A property's places come from its parts too.
  select array_agg(distinct x) into v_members from (
    select unnest(v_all) as x
    union select ancestor_id from public.containment_closure where descendant_id = any(v_all) and kind = 'component'
  ) s;
  perform public.note_types(v_members);
  with gone as (delete from public.list_member_places where entity_id = any(v_members) returning list_id, place_id)
  select array_agg(distinct list_id), array_agg(distinct place_id) into v_lists, v_places from gone;
  insert into public.list_member_places (list_id, entity_id, place_id)
  with m as (select list_id, entity_id from public.list_members where not excluded and entity_id = any(v_members))
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0
  union
  select m.list_id, m.entity_id, cl.ancestor_id
  from m
  join public.entity_locations el on el.entity_id = m.entity_id
  join public.containment_closure cl on cl.descendant_id = el.place_id and cl.kind = 'geographic'
  union
  select t.list_id, t.entity_id, t.part_id from public.list_types_of() t where t.entity_id = any(v_members);

  -- The number on each part of a list, for the lists and places that were or are now involved.
  select array_agg(distinct list_id), array_agg(distinct place_id) into v_lists, v_places from (
    select unnest(v_lists) as list_id, null::bigint as place_id union all select null, unnest(v_places)
    union all select list_id, place_id from public.list_member_places where entity_id = any(v_members)
  ) s;
  delete from public.list_place_counts where list_id = any(v_lists) and place_id = any(v_places);
  insert into public.list_place_counts (list_id, place_id, members)
    select list_id, place_id, count(*)::int from public.list_member_places
    where list_id = any(v_lists) and place_id = any(v_places) group by 1, 2;
end $function$;

CREATE OR REPLACE FUNCTION public.refresh_list_member_places()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int; changed int; more int;
begin
  perform public.note_types(null);
  drop table if exists pg_temp.fresh_places;
  create temp table fresh_places(list_id, entity_id, place_id) on commit drop as
  with m as (select list_id, entity_id from public.list_members where excluded = false)
  select m.list_id, m.entity_id, cc.ancestor_id
  from m join public.containment_closure cc
    on cc.descendant_id = m.entity_id and cc.kind = 'geographic' and cc.depth > 0
  union
  select m.list_id, m.entity_id, cg.ancestor_id
  from m
  join public.containment_closure ck on ck.ancestor_id = m.entity_id and ck.kind = 'component' and ck.depth > 0
  join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = 'geographic' and cg.depth > 0
  union
  select m.list_id, m.entity_id, cl.ancestor_id
  from m
  join public.entity_locations el on el.entity_id = m.entity_id
  join public.containment_closure cl on cl.descendant_id = el.place_id and cl.kind = 'geographic'
  union
  select t.list_id, t.entity_id, t.part_id from public.list_types_of() t;
  get diagnostics n = row_count;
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
end $function$;

-- The types of a list that can be followed: at least ten things, not the whole list, and enough of them known.
create function public.list_type_parts(p_list bigint) returns table (part_id bigint, name text, name_key text, members integer, fact text, own text)
language sql stable set search_path = '' as $$
  select t.id, t.name, t.name_key, n.members, t.key || ':' || t.value, coalesce(t.own_name, replace(f.own_name, '{}', t.name))
  from public.lists l
  join public.list_sizes z on z.list_id = l.id
  join public.catalogues c on c.id = l.catalogue_id
  join public.category_facts f on f.entity_type_id = c.entity_type_id
  join public.category_types t on t.entity_type_id = f.entity_type_id and t.key = f.key and (f.follow_only is null or t.value = any (f.follow_only))
  join public.list_place_counts n on n.list_id = l.id and n.place_id = t.id and n.members >= 10 and n.members < z.members
  where l.id = p_list and public.list_follow_mode(l.id) <> 'whole'
$$;
revoke execute on function public.list_type_parts(bigint) from public;
grant execute on function public.list_type_parts(bigint) to anon, authenticated;

-- Your own ticks per type of a list.
create function public.my_type_ticks(p_list bigint) returns table (part_id bigint, n integer)
language sql stable set search_path = '' as $$
  select pc.place_id, count(*)::int
  from public.my_reached_entities() r
  cross join lateral (select m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id and m.list_id = p_list offset 0) pc
  join public.category_types t on t.id = pc.place_id
  where exists (select 1 from public.list_members lm where lm.list_id = p_list and lm.entity_id = pc.entity_id and not lm.excluded offset 0)
    and not exists (select 1 from public.list_tick_exceptions x where x.user_id = (select auth.uid()) and x.list_id = p_list and x.entity_id = pc.entity_id)
  group by 1
$$;
revoke execute on function public.my_type_ticks(bigint) from public, anon;
grant execute on function public.my_type_ticks(bigint) to authenticated;

-- The parts you chose, of all lists or of these, with what they are called.
create function public.my_chosen_parts(p_lists bigint[] default null)
returns table (list_id bigint, part_id bigint, name text, code text, fact text, own text)
language sql stable set search_path = '' as $$
  select c.list_id, c.part_id, p.name, p.code, p.fact, p.own
  from public.list_part_choices c
  cross join lateral (select x.name, x.code, x.fact, x.own from public.part_names x where x.id = c.part_id offset 0) p
  where c.user_id = (select auth.uid()) and c.shown and (p_lists is null or c.list_id = any (p_lists))
  order by c.chosen_at, c.part_id
$$;
revoke execute on function public.my_chosen_parts(bigint[]) from public, anon;
grant execute on function public.my_chosen_parts(bigint[]) to authenticated;

-- The app that is live while this is applied asks for the place behind a choice through the foreign key that is gone.
-- This gives it the same answer. Nothing else uses it, so it can go in a later migration.
create function public.entities(public.list_part_choices) returns setof public.entities rows 1
language sql stable set search_path = '' as $$ select * from public.entities where id = $1.part_id $$;
revoke execute on function public.entities(public.list_part_choices) from public, anon;
grant execute on function public.entities(public.list_part_choices) to authenticated;

drop function public.list_follow_parts(bigint);
CREATE OR REPLACE FUNCTION public.list_follow_parts(p_list bigint)
 RETURNS TABLE(part_id bigint, name text, name_key text, kind text, code text, members integer, fact text, own text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select e.id, e.canonical_name, e.name_key, k.kind, case when k.kind = 'country' then e.natural_key end, c.members, null::text, null::text
  from public.lists l
  join public.list_sizes z on z.list_id = l.id
  join public.list_place_counts c on c.list_id = l.id and c.members >= 10 and c.members < z.members
  join public.entities e on e.id = c.place_id
  join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'state', 'city')
  cross join lateral (select case t.key when 'territory' then 'country' else t.key end as kind) k
  where l.id = p_list and (l.follow_parts is null or case k.kind when 'state' then 'country' else k.kind end = any (l.follow_parts)) and public.list_follow_mode(l.id) <> 'whole'
  union all
  select t.part_id, t.name, t.name_key, 'type', null, t.members, t.fact, t.own from public.list_type_parts(p_list) t
$function$;
revoke execute on function public.list_follow_parts(bigint) from public;
grant execute on function public.list_follow_parts(bigint) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_follow_choices(p_list bigint, p_part bigint DEFAULT NULL::bigint, p_country text DEFAULT NULL::text, p_q text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with ok as materialized (select * from public.list_follow_parts(p_list)),
  f as (select whole from public.list_follows where user_id = (select auth.uid()) and list_id = p_list),
  chosen as (
    select c.part_id from public.list_part_choices c, f
    where not f.whole and c.user_id = (select auth.uid()) and c.list_id = p_list and c.shown
  ),
  word as (select replace(replace(public.f_unaccent(trim(p_q)), '%', ''), '_', '') as w),
  mine as (
    select cc.ancestor_id as part_id, count(distinct l.entity_id) as n
    from public.log_reach l
    join (select descendant_id, ancestor_id from public.containment_closure where kind = 'geographic' and depth > 0
          union all
          select el.entity_id, g.ancestor_id from public.entity_locations el
          join public.containment_closure g on g.descendant_id = el.place_id and g.kind = 'geographic') cc
      on cc.descendant_id = l.entity_id
    where l.user_id = (select auth.uid()) and l.status = 'logged' and p_q is null
    group by 1
  ),
  most as (
    select ok.part_id, row_number() over (partition by ok.kind order by m.n desc, ok.members desc, ok.part_id) as nr
    from mine m join ok using (part_id) where m.n > 1 and ok.kind <> 'continent'
  ),
  -- Types stand above the places: what you ticked most, else the biggest.
  types as (
    select ok.part_id, row_number() over (order by coalesce(m.n, 0) desc, ok.members desc, ok.part_id) as nr
    from ok left join public.my_type_ticks(p_list) m using (part_id) where ok.kind = 'type' and p_q is null
  ),
  pick as (
    select ok.*, case
        when p_q is not null then case when ok.name_key like (select w from word) || '%' then 0 else 1 end
        when ok.part_id = p_part then 0
        when ok.part_id in (select part_id from chosen) then 1
        when ok.part_id in (select part_id from types where nr <= 3) then 1.5
        when ok.part_id in (select part_id from most where nr <= 2) then case ok.kind when 'city' then 2 else 3 end
        when ok.code = upper(p_country) then 3
        when ok.kind = 'continent' then 4 end as o
    from ok
    where p_q is null or length((select w from word)) > 1 and ok.name_key like '%' || (select w from word) || '%'
  ),
  -- A part you follow that is not on offer any more still shows, so that you can take it off.
  gone as (
    select e.id as part_id, e.name, e.code, e.fact, n.members
    from chosen c join public.part_names e on e.id = c.part_id
    join public.list_place_counts n on n.list_id = p_list and n.place_id = c.part_id
    where p_q is null and c.part_id not in (select part_id from ok)
  ),
  shown as (
    select part_id, name, code, fact, members, o, row_number() over (partition by fact is null order by o, members desc, name) as nr from pick where o is not null
  )
  select jsonb_build_object(
    'mode', case when exists (select 1 from ok) then public.list_follow_mode(p_list) else 'whole' end,
    'total', (select members from public.list_sizes where list_id = p_list),
    'followed', exists (select 1 from f), 'whole', coalesce((select whole from f), false),
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.part_id::text, 'name', x.name, 'code', x.code, 'fact', x.fact, 'total', x.members,
        'on', x.part_id in (select part_id from chosen), 'near', x.o < 4 and x.o <> 1.5) order by x.o, x.fact is null, x.nr)
      from (select part_id, name, code, fact, members, o, nr from shown where nr <= case when p_q is null then 6 else 20 end or o = 1 and p_q is null
            union all select part_id, name, code, fact, members, 1, 0 from gone) x), '[]'))
$function$;

drop function public.my_followed_lines();
drop function public.my_list_lines(bigint[]);
CREATE OR REPLACE FUNCTION public.my_list_lines(p_list_ids bigint[])
 RETURNS TABLE(list_id bigint, part_id bigint, name text, code text, done integer, total integer, fact text, own text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with mine as materialized (
    select pc.list_id, pc.place_id, pc.entity_id
    from public.my_reached_entities() r
    cross join lateral (select m.list_id, m.place_id, m.entity_id from public.list_member_places m where m.entity_id = r.entity_id offset 0) pc
    where pc.list_id = any (p_list_ids)
  ),
  -- Looked up once for each thing on a list, however many places it is in.
  counts as materialized (
    select x.list_id, x.entity_id from (select distinct m.list_id, m.entity_id from mine m) x
    where exists (select 1 from public.list_members lm where lm.list_id = x.list_id and lm.entity_id = x.entity_id and not lm.excluded offset 0)
      and not exists (select 1 from public.list_tick_exceptions t
                      where t.user_id = (select auth.uid()) and t.list_id = x.list_id and t.entity_id = x.entity_id)
  ),
  hit as materialized (
    select m.list_id, m.place_id, count(distinct m.entity_id)::int as n
    from mine m
    where (m.list_id, m.entity_id) in (select c.list_id, c.entity_id from counts c)
    group by 1, 2
  ),
  choice as materialized (
    select c.list_id, c.part_id, c.shown from public.list_part_choices c
    where c.user_id = (select auth.uid()) and c.list_id = any(p_list_ids)
  ),
  -- Only lists where something is ticked can get lines by themselves.
  open as materialized (
    select x.list_id, z.members as n from (select distinct h.list_id from hit h) x
    cross join lateral (select s.members from public.list_sizes s where s.list_id = x.list_id offset 0) z
    where public.list_follow_mode(x.list_id) <> 'whole'
      and not exists (select 1 from public.list_follows f where f.user_id = (select auth.uid()) and f.list_id = x.list_id and not f.whole)
  ),
  cand as materialized (
    select h.list_id, h.place_id, h.n, t.key as type_key, c.members
    from hit h
    join open o on o.list_id = h.list_id
    -- A place that holds the whole list is no part of it.
    cross join lateral (select x.members from public.list_place_counts x
      where x.list_id = h.list_id and x.place_id = h.place_id and x.members >= 10 and x.members < o.n offset 0) c
    cross join lateral (select x.entity_type_id from public.entities x where x.id = h.place_id offset 0) e
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('continent', 'country', 'territory', 'state', 'city')
  ),
  -- Every place that holds one of these, with the ticks of that one.
  above as materialized (
    select b.list_id, cc.ancestor_id, b.n from cand b
    cross join lateral (select x.ancestor_id from public.containment_closure x
      where x.descendant_id = b.place_id and x.kind = 'geographic' and x.depth > 0 offset 0) cc
  ),
  auto as materialized (
    select a.list_id, a.place_id,
           row_number() over (partition by a.list_id order by a.n desc, a.n::float / a.members desc, a.place_id) as nr
    from cand a
    where (a.list_id, a.place_id, a.n) not in (select x.list_id, x.ancestor_id, x.n from above x)
      and (a.type_key <> 'continent' or a.list_id not in (select b.list_id from cand b where b.type_key <> 'continent'))
  ),
  line as materialized (
    select c.list_id, c.part_id from choice c where c.shown
    union
    select a.list_id, a.place_id from auto a where a.nr <= 3
      and not exists (select 1 from choice c where c.list_id = a.list_id and c.part_id = a.place_id and not c.shown)
  )
  select l.list_id, l.part_id, e.name, e.code, coalesce(h.n, 0), c.members, e.fact, e.own
  from line l
  cross join lateral (select x.members from public.list_place_counts x where x.list_id = l.list_id and x.place_id = l.part_id offset 0) c
  cross join lateral (select x.name, x.code, x.fact, x.own from public.part_names x where x.id = l.part_id offset 0) e
  left join hit h on h.list_id = l.list_id and h.place_id = l.part_id
  order by l.list_id, coalesce(h.n, 0) desc, e.name
$function$;

CREATE OR REPLACE FUNCTION public.my_followed_lines()
 RETURNS TABLE(list_id bigint, part_id bigint, name text, code text, done integer, total integer, fact text, own text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select * from public.my_list_lines(array(select f.list_id from public.list_follows f where f.user_id = (select auth.uid())))
$function$;
revoke execute on function public.my_list_lines(bigint[]), public.my_followed_lines() from public, anon;
grant execute on function public.my_list_lines(bigint[]), public.my_followed_lines() to authenticated;

CREATE OR REPLACE FUNCTION public.profile_page(p_username text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with who as (
    select p.id, p.username, p.display_name, p.bio, p.avatar_url, s.state, p.show_lists or s.state = 'friends' as open
    from public.profiles p, lateral (select public.friend_state((select auth.uid()), p.id) as state) s
    where lower(p.username) = lower(p_username) and (p.profile_public or s.state = 'friends')
  ),
  mine as (
    select distinct coalesce(m.surviving_id, l.entity_id) as entity_id
    from who join public.logs l on l.user_id = who.id and l.status = 'logged' and l.visibility <> 'private'
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    -- A draft is a thing others can't see yet, so it doesn't count for them either.
    join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id) and e.status <> 'draft'
  ),
  reached as (
    select distinct cc.ancestor_id as entity_id
    from (select entity_id from mine
      union
      select k.entity_id from who join public.log_reach k on k.user_id = who.id and k.linked and k.status = 'logged' and k.visibility <> 'private'
      join public.entities e on e.id = k.entity_id and e.status <> 'draft') x
    join public.containment_closure cc on cc.descendant_id = x.entity_id
  ),
  followed as (
    select l.id, l.name, l.slug, l.icon, l.hue, t.key as category, array_position(pl.lists, l.id) as place, f.position, f.followed_at, s.pin_position, f.whole,
      case when not f.whole then array(select c.part_id from public.list_part_choices c where c.user_id = who.id and c.list_id = l.id and c.shown) end as parts
    from who
    join public.list_follows f on f.user_id = who.id
    left join public.profile_layouts pl on pl.user_id = who.id
    join public.lists l on l.id = f.list_id and l.visibility = 'public'
    left join public.catalogues c on c.id = l.catalogue_id
    left join public.entity_types t on t.id = c.entity_type_id
    left join public.user_list_settings s on s.user_id = who.id and s.list_id = l.id
    where not coalesce(s.progress_hidden, false)
  ),
  shown as (
    select f.* from followed f, who where who.open or f.pin_position is not null
    order by f.pin_position nulls last, f.place nulls last, f.position, f.followed_at limit 200
  ),
  counts as (
    select sh.id,
           count(*) filter (where r.entity_id is not null and x.entity_id is null)::int as done,
           count(lm.entity_id)::int as total
    from who, shown sh
    join public.list_members lm on lm.list_id = sh.id and not lm.excluded
      and (sh.whole or exists (select 1 from public.list_member_places mp
                               where mp.list_id = sh.id and mp.entity_id = lm.entity_id and mp.place_id = any (sh.parts)))
    left join reached r on r.entity_id = lm.entity_id
    left join public.list_tick_exceptions x
      on x.user_id = (select id from who) and x.list_id = lm.list_id and x.entity_id = lm.entity_id
    group by sh.id
  )
  select jsonb_build_object(
    'username', who.username, 'name', who.display_name, 'bio', who.bio, 'avatar', who.avatar_url, 'open', who.open, 'state', who.state,
    'place', (
      select jsonb_build_object('city', city.canonical_name, 'country', land.canonical_name, 'code', land.natural_key)
      from public.profile_places x
      left join public.entities city on city.id = x.city_id
      left join public.entities land on land.id = x.country_id
      where x.user_id = who.id and (x.city_id is not null or x.country_id is not null)
        and (x.audience = 'public' or (x.audience = 'friends' and who.state = 'friends'))),
    'friends', (select count(*) from public.friendships f where f.status = 'friends' and who.id in (f.asker, f.asked)),
    'things', (select count(*) from mine),
    -- Only pins on lists that show, so a hidden or private list never gives itself away.
    'pin_order', coalesce((select jsonb_agg(k.pin order by k.nr) from public.profile_layouts pl, unnest(pl.pins) with ordinality k(pin, nr)
      where pl.user_id = who.id and exists (select 1 from followed f where f.id::text = split_part(k.pin, ':', 1))), '[]'::jsonb),
    'lists', (select count(*) from followed),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id::text, 'name', sh.name, 'slug', sh.slug, 'category', sh.category, 'icon', sh.icon, 'hue', sh.hue, 'pin', sh.pin_position, 'parts', (select jsonb_agg(e.name order by e.name) from public.part_names e where e.id = any (sh.parts)),
        'own', case when cardinality(sh.parts) = 1 then (select e.own from public.part_names e where e.id = sh.parts[1]) end,
        'done', coalesce(c.done, 0), 'total', coalesce(c.total, 0),
        'yours', exists (select 1 from public.list_follows y where y.user_id = (select auth.uid()) and y.list_id = sh.id)
      ) order by sh.place nulls last, sh.position, sh.followed_at, sh.id)
      from shown sh left join counts c on c.id = sh.id), '[]'::jsonb))
  from who
$function$;

CREATE OR REPLACE FUNCTION public.my_same_list(p_ids bigint[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with want as (select distinct i as id from unnest(p_ids[1:500]) i), n as (select count(*)::numeric as n from want),
  hit as (
    select m.list_id, null::bigint as place_id, count(*)::numeric as same,
      (select count(*) from public.list_members a where a.list_id = m.list_id and not a.excluded) as total
    from want join public.list_members m on m.entity_id = want.id and not m.excluded group by m.list_id
    union all
    select p.list_id, p.place_id, count(*), max(c.members)
    from want join public.list_member_places p on p.entity_id = want.id
    join public.list_place_counts c on c.list_id = p.list_id and c.place_id = p.place_id group by p.list_id, p.place_id
  )
  select jsonb_build_object('slug', l.slug, 'name', l.name, 'part', e.id::text, 'part_name', e.name, 'fact', e.fact, 'own', e.own, 'total', h.total)
  from hit h cross join n join public.lists l on l.id = h.list_id and l.is_official and l.visibility = 'public' and l.derived_from_entity_id is null
  left join public.part_names e on e.id = h.place_id
  where n.n >= 5 and h.same >= 0.8 * n.n and h.same >= 0.8 * h.total
  order by h.same / greatest(n.n, h.total) desc, h.place_id is not null, h.list_id limit 1;
$function$;

-- The types of a list with their sizes, from the counts that are kept, so no thing is read. In a place on the list: how many there.
-- all: on the whole list. own: what following it is called, empty when it can't be followed.
create or replace function public.list_facts(p_list bigint, p_part bigint default null) returns jsonb
language sql stable set search_path = '' as $$
  with t as materialized (
    select t.id, f.key, f.position, t.value, t.name, n.members
    from public.lists l
    join public.catalogues c on c.id = l.catalogue_id
    join public.category_facts f on f.entity_type_id = c.entity_type_id
    join public.category_types t on t.entity_type_id = f.entity_type_id and t.key = f.key
    join public.list_place_counts n on n.list_id = l.id and n.place_id = t.id
    where l.id = p_list
  ),
  here as (
    select t.id, t.members from t where p_part is null
    union all
    select o.place_id, count(*)::int
    from public.list_member_places a
    cross join lateral (select o.place_id from public.list_member_places o where o.entity_id = a.entity_id and o.list_id = p_list offset 0) o
    where p_part is not null and a.list_id = p_list and a.place_id = p_part and o.place_id in (select id from t)
    group by 1
  ),
  can as materialized (select part_id, own from public.list_type_parts(p_list))
  select jsonb_build_object(
    'total', coalesce(case when p_part is null then (select members from public.list_sizes where list_id = p_list)
      else (select members from public.list_place_counts where list_id = p_list and place_id = p_part) end, 0),
    'facts', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.key, 'known', x.known, 'values', x.options) order by x.position)
      from (select t.key, t.position, sum(h.members)::int as known,
                   jsonb_agg(jsonb_build_object('id', t.id::text, 'value', t.value, 'name', t.name, 'members', h.members, 'all', t.members,
                     'own', (select c.own from can c where c.part_id = t.id)) order by h.members desc, t.value) as options
            from t join here h on h.id = t.id group by t.key, t.position) x), '[]'::jsonb))
$$;

-- "Ferrari cars", "indoor karting": a type of one of our lists, from the name of a new list. Every word must fit, so
-- "art museums in Paris" finds nothing: that isn't what we have.
create function public.type_by_name(p_name text) returns jsonb
language sql stable set search_path = '' as $$
  with words as (
    select array(select distinct rtrim(w, 's') from regexp_split_to_table(public.f_unaccent(left(p_name, 80)), '[^a-z0-9]+') w
      where w <> '' and w not in ('my', 'the', 'all', 'a', 'of', 'every')) as w
  ),
  offer as (
    select l.id, l.name as list, l.slug, p.*,
      array(select rtrim(w, 's') from regexp_split_to_table(p.name_key, '[^a-z0-9]+') w where w <> '') as own_words,
      array(select rtrim(w, 's') from regexp_split_to_table(public.f_unaccent(l.name || ' ' || p.own || ' ' || t.name), '[^a-z0-9]+') w where w <> '') as all_words,
      array(select rtrim(w, 's') from regexp_split_to_table(public.f_unaccent(l.name || ' ' || t.name), '[^a-z0-9]+') w where w <> '') as list_words
    from words
    join public.lists l on l.is_official and l.visibility = 'public' and l.taken_down_at is null and l.derived_from_entity_id is null
    join public.catalogues c on c.id = l.catalogue_id
    join public.entity_types t on t.id = c.entity_type_id and t.id in (select entity_type_id from public.category_facts)
    cross join lateral public.list_type_parts(l.id) p
    where cardinality(words.w) > 1
  )
  select jsonb_build_object('list', o.id::text, 'slug', o.slug, 'name', o.own, 'part', o.part_id::text, 'fact', o.fact, 'total', o.members,
    'followed', exists (select 1 from public.list_part_choices c join public.list_follows f on f.user_id = c.user_id and f.list_id = c.list_id
      where c.user_id = (select auth.uid()) and c.list_id = o.id and c.part_id = o.part_id and c.shown))
  from offer o, words
  where words.w @> o.own_words and words.w <@ o.all_words and words.w && o.list_words
  order by cardinality(o.own_words) desc, o.members desc, o.id limit 1
$$;
revoke execute on function public.type_by_name(text) from public, anon;
grant execute on function public.type_by_name(text) to authenticated;

-- For the first minutes: the five largest types of each of our lists that has them.
create function public.types_to_pick() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.id::text, x.types), '{}'::jsonb) from (
    select l.id, (select jsonb_agg(jsonb_build_object('id', p.part_id::text, 'name', p.name) order by p.members desc, p.name)
      from (select * from public.list_type_parts(l.id) t order by t.members desc, t.name limit 5) p) as types
    from public.lists l join public.catalogues c on c.id = l.catalogue_id
    where l.is_official and l.visibility = 'public' and l.taken_down_at is null and l.derived_from_entity_id is null
      and c.entity_type_id in (select f.entity_type_id from public.category_facts f)) x
  where x.types is not null
$$;
revoke execute on function public.types_to_pick() from public;
grant execute on function public.types_to_pick() to anon, authenticated;
