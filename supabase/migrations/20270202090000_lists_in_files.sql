-- Long catalogues mostly in files: the things nobody ever logged stand in the public bucket "shelves" and not in the
-- database (Alex, 31 Dec 2026, McDonald's first). The database knows per list which file is the one of now, which things
-- are in it and how many there are per place, so every count is whole. src/lib/shelf puts both together in every answer.

create table public.shelves (
  list_id bigint primary key references public.lists (id) on delete cascade,
  -- The folder of the files.
  release text not null,
  -- Which things are in the files, and which of those stand in the database all the same: the database is right about them.
  ids int8multirange not null,
  off int8multirange not null,
  -- How many are in the files only.
  things int not null default 0,
  made_at timestamptz not null default now()
);
create table public.shelf_counts (
  list_id bigint not null references public.shelves (list_id) on delete cascade,
  place_id bigint not null,
  things int not null,
  primary key (list_id, place_id)
);
-- Every place in the files, as they were made: shelf_counts follows a merge of two places, this doesn't.
create table public.shelf_places (
  list_id bigint not null references public.shelves (list_id) on delete cascade,
  place_id bigint not null,
  primary key (list_id, place_id)
);
alter table public.shelves enable row level security;
alter table public.shelf_counts enable row level security;
alter table public.shelf_places enable row level security;
-- Only what the app needs to join both, and nothing of anybody.
create policy "Anyone can read" on public.shelves for select using (true);
revoke all on public.shelves, public.shelf_counts, public.shelf_places from anon, authenticated;
grant select on public.shelves to anon, authenticated;

insert into storage.buckets (id, name, public) values ('shelves', 'shelves', true) on conflict (id) do nothing;

-- How many things of a list are in a place, files included. Read this instead of counting list_member_places.
create view public.part_sizes with (security_invoker = true) as
select list_id, place_id, sum(n)::int as members from (
  select p.list_id, p.place_id, count(*) as n from public.list_member_places p
    where (p.list_id, p.entity_id) not in (select w.list_id, w.entity_id from public.list_waiting w) group by 1, 2
  union all
  select c.list_id, c.place_id, c.things from public.shelf_counts c where c.things > 0) x
group by 1, 2;
revoke all on public.part_sizes from anon, authenticated;

create or replace function public.count_list_sizes(p_lists bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- The row is locked before counting, so two changes to one list at the same time can't miss each other.
  insert into public.list_sizes (list_id, members)
    select l.id, 0 from public.lists l where l.id = any (p_lists) order by l.id
    on conflict (list_id) do update set members = public.list_sizes.members;
  update public.list_sizes s
    set members = (select count(*) from public.list_members m where m.list_id = s.list_id and not m.excluded
      and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id))
      + coalesce((select h.things from public.shelves h where h.list_id = s.list_id), 0)
    where s.list_id = any (p_lists);
end $function$
;

create or replace function public.refresh_types(p_ids bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select list_id, place_id, members from public.part_sizes where list_id = any (v_lists) and place_id = any (v_parts);
end $function$
;

create or replace function public.refresh_list(p_list bigint)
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
    select list_id, place_id, members from public.part_sizes where list_id = p_list;
end $function$
;

create or replace function public.refresh_members(v_members bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_lists bigint[]; v_places bigint[];
begin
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
    select list_id, place_id, members from public.part_sizes where list_id = any(v_lists) and place_id = any(v_places);
end $function$
;

create or replace function public.refresh_list_member_places()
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
  where not exists (select 1 from pg_temp.fresh_places f where f.list_id = c.list_id and f.place_id = c.place_id)
    and not exists (select 1 from public.shelf_counts h where h.list_id = c.list_id and h.place_id = c.place_id and h.things > 0);
  insert into public.list_place_counts as c (list_id, place_id, members)
  select list_id, place_id, sum(x.things)::int from (
    select f.list_id, f.place_id, count(*) as things from pg_temp.fresh_places f
      where (f.list_id, f.entity_id) not in (select w.list_id, w.entity_id from public.list_waiting w) group by 1, 2
    union all select h.list_id, h.place_id, h.things from public.shelf_counts h where h.things > 0) x group by 1, 2
  on conflict (list_id, place_id) do update set members = excluded.members where c.members <> excluded.members;
  drop table pg_temp.fresh_places;
  if changed + more > 0 then
    analyze public.list_member_places;
    analyze public.list_place_counts;
  end if;
  return n;
end $function$
;

create or replace function public.list_basics(p_list bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('total', coalesce((select z.members from public.list_sizes z where z.list_id = p_list), 0),
    'ranked', exists (select 1 from public.list_members m where m.list_id = p_list and not m.excluded and m.rank is not null), 'hosts', (select l.takes_hosts from public.lists l where l.id = p_list))
  || (select jsonb_build_object('years', count(x.year_num) > count(*) / 2, 'placed', count(x.lat) > count(*) / 2 or exists (select 1 from public.shelves h where h.list_id = p_list and h.things > 0)) from (
      select m.year_num, m.lat from public.list_members m where m.list_id = p_list and not m.excluded limit 2000) x)
$function$
;

-- What the app asks before it knows of any files: which lists have them. moved: places that went into another one since the
-- files were made, so what is in there is found under the new one.
create function public.shelf_state() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('list', h.list_id::text, 'release', h.release, 'ids', h.ids::text, 'off', h.off::text, 'moved', (
      select coalesce(jsonb_agg(jsonb_build_array(m.merged_id::text, m.surviving_id::text)), '[]') from public.entity_merges m
      where m.unmerged_at is null and exists (select 1 from public.shelf_places p where p.list_id = h.list_id and p.place_id = m.merged_id offset 0))) order by h.list_id), '[]')
  from public.shelves h
$$;
create function public.shelf_place_merged() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.unmerged_at is not null then return null; end if;
  insert into public.list_place_counts as c (list_id, place_id, members)
    select o.list_id, new.surviving_id, o.things from public.shelf_counts o where o.place_id = new.merged_id
    on conflict (list_id, place_id) do update set members = c.members + excluded.members;
  update public.list_place_counts c set members = c.members - o.things from public.shelf_counts o where o.place_id = new.merged_id and c.list_id = o.list_id and c.place_id = o.place_id;
  delete from public.list_place_counts c using public.shelf_counts o where o.place_id = new.merged_id and c.list_id = o.list_id and c.place_id = o.place_id and c.members <= 0;
  insert into public.shelf_counts as c (list_id, place_id, things)
    select o.list_id, new.surviving_id, o.things from public.shelf_counts o where o.place_id = new.merged_id
    on conflict (list_id, place_id) do update set things = c.things + excluded.things;
  delete from public.shelf_counts where place_id = new.merged_id;
  return null;
end $$;
create trigger shelf_place_merged after insert on public.entity_merges for each row execute function public.shelf_place_merged();

-- What of these lists you follow, and what a log there asks: what the plus and the search need to know about a thing in a file.
create function public.my_shelf_sees() returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('list', l.id::text, 'name', l.name, 'slug', l.slug, 'open', l.is_official or l.visibility = 'public',
      'repeatable', (select y.repeatable from public.catalogues c join public.entity_types y on y.id = c.entity_type_id where c.id = l.catalogue_id),
      'follows', f.list_id is not null, 'whole', coalesce(f.whole, false), 'way', f.way,
      'parts', (select coalesce(jsonb_agg(c.part_id::text), '[]') from public.list_part_choices c where c.list_id = l.id and c.user_id = (select auth.uid()) and c.shown),
      'asks', case when f.list_id is not null then (select jsonb_agg(jsonb_build_object('field_key', c.field_key, 'placement', c.placement, 'position', c.position,
        'label_override', c.label_override, 'options_override', c.options_override) order by c.position, c.field_key) from public.list_log_fields c where c.list_id = l.id) end,
      'own', (select coalesce(jsonb_agg(distinct jsonb_build_array(m.entity_id::text, m.lat, m.lng)), '[]') from public.logs g
        join public.list_members m on m.list_id = l.id and m.entity_id = g.entity_id where g.user_id = (select auth.uid()) and g.status = 'logged')) order by l.id), '[]')
  from public.shelves h join public.lists l on l.id = h.list_id
  left join public.list_follows f on f.list_id = l.id and f.user_id = (select auth.uid())
$$;

-- Per place around the city, the things of the list that are in the database, in the order of start_things().
create function public.start_shelf(p_list bigint, p_city bigint) returns jsonb language sql stable set search_path to '' as $$
  with c as (select e.id, e.lat, e.lng from public.entities e where e.id = p_city),
  step as (
    select e.id, e.canonical_name as name, t.key as kind, n.members, case t.key when 'city' then 1 when 'state' then 2 else 3 end as step
    from public.containment_closure cc
    join public.entities e on e.id = cc.ancestor_id
    join public.entity_types t on t.id = e.entity_type_id and t.key in ('city', 'state', 'country', 'territory')
    join public.list_place_counts n on n.list_id = p_list and n.place_id = e.id and n.members between 1 and 800
    where cc.descendant_id = p_city and cc.kind = 'geographic' and (t.key <> 'city' or e.id = p_city)
  ), row as (
    select s.id as step, x.* from step s cross join lateral (
      select p.entity_id, t.rank, w.pages, (m.lat - c.lat) ^ 2 + ((m.lng - c.lng) * cos(radians(c.lat))) ^ 2 as far
      from c, (select a.entity_id from public.list_member_places a where a.list_id = p_list and a.place_id = s.id offset 0) p
      cross join lateral (select a.lat, a.lng from public.list_members a where a.list_id = p_list and a.entity_id = p.entity_id and not a.excluded offset 0) m
      cross join lateral (select 1 from public.entities e where e.id = p.entity_id and not public.is_closed(e.attributes) offset 0) open
      left join public.known_things w on w.entity_id = p.entity_id
      left join (select a.entity_id, min(a.rank) as rank from public.lists o join public.lists l on l.id = p_list and l.catalogue_id is not null
        join public.catalogues lc on lc.id = l.catalogue_id join public.catalogues oc on oc.id = o.catalogue_id and oc.entity_type_id = lc.entity_type_id
        join public.list_members a on a.list_id = o.id and not a.excluded
        where o.city_id = p_city and o.is_official and o.visibility = 'public' and o.name like 'Top %' group by 1) t on t.entity_id = p.entity_id
      where (p_list, p.entity_id) not in (select o.list_id, o.entity_id from public.waiting_for_others() o)
      order by t.rank nulls last, w.pages desc nulls last, far nulls last, p.entity_id limit 40) x
  )
  select jsonb_build_object('lat', (select lat from c), 'lng', (select lng from c), 'size', (select z.members from public.list_sizes z where z.list_id = p_list),
    'steps', coalesce((select jsonb_agg(jsonb_build_object('id', s.id::text, 'name', s.name, 'kind', s.kind, 'members', s.members,
      'order', (select coalesce(jsonb_agg(jsonb_build_array(r.entity_id::text, r.rank, r.pages, r.far) order by r.rank nulls last, r.pages desc nulls last, r.far nulls last, r.entity_id), '[]') from row r where r.step = s.id)) order by s.step) from step s), '[]'),
    'rows', public.start_rows(p_list, array(select distinct entity_id from row), null) -> 'rows')
$$;

-- The usual answer about what is in the database, with what the app needs to put the things in the files in between, so
-- that it stays one question. Everything in it is asked as the person who looks.
create function public.with_shelf(p_fn text, p_args jsonb) returns jsonb language plpgsql stable set search_path to '' as $$
declare a jsonb := p_args; v jsonb; x jsonb := '{}'; v_list bigint := coalesce(a ->> 'p_list_id', a ->> 'p_list')::bigint; v_part bigint := (a ->> 'p_part')::bigint; v_rows bigint[];
begin
  if p_fn = 'page' then
    if coalesce((select z.members - h.things from public.shelves h join public.list_sizes z on z.list_id = h.list_id where h.list_id = v_list), 0) > 10000 and a ->> 'p_fact' is null and a -> 'p_only' is null then
      v := public.my_long_list_page(v_list, v_part, coalesce(a ->> 'p_sort', 'az'), (a ->> 'p_limit')::int, coalesce((a ->> 'p_offset')::int, 0), coalesce(a ->> 'p_filter', 'all'), a ->> 'p_q', (a ->> 'p_lat')::float8, (a ->> 'p_lng')::float8);
    else
      v := public.my_list_page(v_list, v_part, coalesce(a ->> 'p_filter', 'all'), coalesce(a ->> 'p_sort', 'az'), a ->> 'p_q', (a ->> 'p_limit')::int, coalesce((a ->> 'p_offset')::int, 0), a ->> 'p_fact',
        case when jsonb_typeof(a -> 'p_only') = 'array' then array(select y::bigint from jsonb_array_elements_text(a -> 'p_only') y) end, (a ->> 'p_lat')::float8, (a ->> 'p_lng')::float8);
    end if;
    v_rows := array(select (r ->> 'id')::bigint from jsonb_array_elements(v -> 'rows') r);
    if a ->> 'p_sort' = 'logged' then
      declare v_been bigint[] := array(select r.entity_id from public.my_reached_for(v_list) r join public.entities e on e.id = r.entity_id join public.entity_types t on t.id = e.entity_type_id and t.key in ('country', 'territory'));
      begin
        x := jsonb_build_object('been', (select coalesce(jsonb_agg(b::text), '[]') from unnest(v_been) b),
          'near', (select coalesce(jsonb_agg(distinct p.entity_id::text), '[]') from public.list_member_places p where p.list_id = v_list and p.entity_id = any (v_rows) and p.place_id = any (v_been)));
      end;
    end if;
    x := x || jsonb_build_object('keys', coalesce((select jsonb_object_agg(m.entity_id, m.sort_key) from public.list_members m where m.list_id = v_list and m.entity_id = any (v_rows)), '{}'));
    if a ->> 'p_sort' = 'near' then
      x := x || jsonb_build_object('far', coalesce((select jsonb_object_agg(m.entity_id, extensions.st_setsrid(extensions.st_makepoint(m.lng, m.lat), 4326)::extensions.geography
          operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint((a ->> 'p_lng')::float8, (a ->> 'p_lat')::float8), 4326)::extensions.geography)
        from public.list_members m where m.list_id = v_list and m.entity_id = any (v_rows) and m.lat is not null), '{}'));
    end if;
  elsif p_fn = 'list_map_view' then
    v := public.list_map_view(v_list, (a ->> 'p_west')::float8, (a ->> 'p_south')::float8, (a ->> 'p_east')::float8, (a ->> 'p_north')::float8, v_part, a ->> 'p_fact', coalesce((a ->> 'p_most')::int, 400));
  elsif p_fn = 'my_list_points' then v := public.my_list_points(v_list, v_part, 1000000, a ->> 'p_fact');
  elsif p_fn = 'my_list_map' then
    v := public.my_list_map(v_list, v_part, p_whole => coalesce((a ->> 'p_whole')::int, 4000), p_fact => a ->> 'p_fact');
  elsif p_fn = 'my_list_things' then
    v := public.my_list_things(v_list, array(select y::bigint from jsonb_array_elements_text(a -> 'p_ids') y));
    v_rows := array(select (r ->> 'id')::bigint from jsonb_array_elements(v) r);
    x := jsonb_build_object('keys', coalesce((select jsonb_object_agg(e.id, e.sort_key) from public.entities e where e.id = any (v_rows)), '{}'));
  elsif p_fn = 'list_same_place' then v := public.list_same_place(v_list, v_part);
  elsif p_fn = 'list_facts' then
    v := public.list_facts(v_list, v_part);
    if v_part is not null then x := jsonb_build_object('all', public.list_facts(v_list, null)); end if;
  elsif p_fn = 'search_things' then v := public.search_things(a ->> 'p_q', a ->> 'p_category', coalesce((a ->> 'p_limit')::int, 30));
  elsif p_fn = 'search_close' then v := public.search_close(a ->> 'p_q', a ->> 'p_category', coalesce((a ->> 'p_limit')::int, 8));
  elsif p_fn = 'admin_find' then v := public.admin_find(a ->> 'p_q', a ->> 'p_type');
  elsif p_fn = 'my_log_things' then
    v := public.my_log_things(a ->> 'p_q', (a ->> 'p_lat')::float8, (a ->> 'p_lng')::float8);
    x := jsonb_build_object('sees', public.my_shelf_sees());
  elsif p_fn = 'list_close_by' then
    v := coalesce((select jsonb_agg(to_jsonb(c)) from public.list_close_by(v_list, (a ->> 'p_lat')::float8, (a ->> 'p_lng')::float8, coalesce((a ->> 'p_metres')::int, 150)) c), '[]');
  elsif p_fn = 'list_has_close' then
    v := to_jsonb(public.list_has_close(v_list, array(select y::float8 from jsonb_array_elements_text(a -> 'p_lats') y), array(select y::float8 from jsonb_array_elements_text(a -> 'p_lngs') y), coalesce((a ->> 'p_metres')::int, 150)));
  elsif p_fn = 'start_things' then
    v := public.start_things(v_list, null);
    if v is not null and a ->> 'p_city' is not null then x := public.start_shelf(v_list, (a ->> 'p_city')::bigint); end if;
  elsif p_fn = 'my_offline_things' then
    v := public.my_offline_things(coalesce((a ->> 'p_max')::int, 3000));
    -- As in my_offline_things(): the shortest first, until there is no more room.
    x := jsonb_build_object('pieces', coalesce((select jsonb_agg(jsonb_build_object('list', s.list_id::text, 'part', s.part_id::text, 'way', s.way)) from (
        select p.*, sum(p.n) over (order by p.n, p.list_id, p.part_id nulls first) as upto from (
          select f.list_id, f.way, null::bigint as part_id, z.members as n from public.list_follows f join public.list_sizes z on z.list_id = f.list_id where f.user_id = (select auth.uid()) and f.whole
          union all
          select f.list_id, f.way, c.part_id, n.members from public.list_follows f
          join public.list_part_choices c on c.list_id = f.list_id and c.user_id = f.user_id and c.shown
          join public.list_place_counts n on n.list_id = c.list_id and n.place_id = c.part_id
          where f.user_id = (select auth.uid()) and not f.whole) p where p.n > 0) s
      join public.shelves h on h.list_id = s.list_id where s.upto <= coalesce((a ->> 'p_max')::int, 3000)), '[]'),
      'types', coalesce((select jsonb_object_agg(y.key, jsonb_build_object('repeatable', y.repeatable, 'rating', exists (select 1 from public.entity_type_log_fields f where f.entity_type_id = y.id and f.field_key = 'rating')))
        from public.shelves h join public.lists l on l.id = h.list_id join public.catalogues c on c.id = l.catalogue_id join public.entity_types y on y.id = c.entity_type_id), '{}'));
  elsif p_fn = 'thing_list_reach' then
    -- A thing in a file: what it is part of comes from the file. The numbers first: made from text inside the question, the row rules keep it off the index.
    v_rows := array(select y::bigint from jsonb_array_elements_text(a -> 'p_up') y);
    v := coalesce((select jsonb_agg(to_jsonb(r)) from (
      select x.list_id, x.reach, coalesce(z.members, 0) as total, l.derived_from_entity_id is null and l.taken_down_at is null and l.left_at is null
          and l.visibility = 'public' and (l.owner_id is null or l.review_state = 'approved') as offered
      from (
        select list_id, min(reach) as reach from (
          select v_list as list_id, 0 as reach
          union all
          select lm.list_id, case t.key when 'continent' then 4 when 'country' then 3 when 'territory' then 3 when 'city' then 2 else 1 end
          from unnest(v_rows) p(id)
          cross join lateral (select e.entity_type_id from public.entities e where e.id = p.id offset 0) e join public.entity_types t on t.id = e.entity_type_id
          cross join lateral (select m.list_id from public.list_members m where m.entity_id = p.id and not m.excluded offset 0) lm) u group by list_id) x
      join public.lists l on l.id = x.list_id left join public.list_sizes z on z.list_id = x.list_id) r), '[]');
  else raise exception 'Unknown question';
  end if;
  return jsonb_build_object('answer', v, 'more', x, 'state', public.shelf_state());
end $$;

-- Signs the rows in the files, as name_mark() does for names: a browser can only bring back what we put there ourselves.
create function public.shelf_mark(p_row text) returns text language sql stable security definer set search_path to '' as $$
  select encode(substring(sha256(convert_to(s.secret || encode(sha256(convert_to(s.secret || chr(31) || p_row, 'UTF8')), 'hex'), 'UTF8')) from 1 for 9), 'base64') from public.name_secret s
$$;

-- Off the shelf: things from a file become rows in the database again, with the number they always had, so every link and
-- every tick on a device still fits. Counts stay as they are.
create function public.off_shelf(p_rows text[], p_marks text[]) returns void language plpgsql security definer set search_path to '' as $$
declare v_row text; v_mark text; r jsonb; v_id bigint; v_list bigint; h public.shelves; v_done bigint[] := '{}'; v_lists bigint[] := '{}';
begin
  if cardinality(p_rows) > 2000 then raise exception 'At most 2,000 at a time'; end if;
  for v_row, v_mark in select x, m from unnest(p_rows, p_marks) u(x, m) order by x loop
    if v_mark is distinct from public.shelf_mark(v_row) then raise exception 'That place is not there any more'; end if;
    r := v_row::jsonb; v_id := (r ->> 'id')::bigint; v_list := (r ->> 'list')::bigint;
    -- Two people at the same moment: the second waits here and then finds it done.
    select * into h from public.shelves s where s.list_id = v_list for update;
    continue when h.list_id is null or not h.ids @> v_id or h.off @> v_id;
    update public.shelves set off = off + int8multirange(int8range(v_id, v_id, '[]')), things = things - 1 where list_id = v_list;
    insert into public.entities (id, entity_type_id, canonical_name, slug, source, source_ref, natural_key, lat, lng, attributes, created_at, updated_at)
      values (v_id, (r ->> 'type')::int, r ->> 'name', r ->> 'slug', r ->> 'source', r ->> 'ref', r ->> 'key', (r ->> 'lat')::float8, (r ->> 'lng')::float8, r -> 'attributes', (r ->> 'made')::timestamptz, (r ->> 'made')::timestamptz);
    insert into public.containment_edges (child_id, parent_id, kind)
      select v_id, p.id, 'geographic' from (select distinct public.resolve_entity(y::bigint) as id from jsonb_array_elements_text(r -> 'edges') y) p
      where exists (select 1 from public.entities e where e.id = p.id) on conflict do nothing;
    insert into public.list_members (list_id, entity_id, pinned) values (v_list, v_id, coalesce((r ->> 'pinned')::boolean, false)) on conflict do nothing;
    -- One less in the files for each place it counted in, before refresh_entities() counts it among the others.
    update public.shelf_counts c set things = c.things - 1 where c.list_id = v_list and c.place_id in (select public.resolve_entity(y::bigint) from jsonb_array_elements_text(r -> 'places') y);
    v_done := v_done || v_id; v_lists := v_lists || v_list;
  end loop;
  if cardinality(v_done) > 0 then
    perform public.refresh_entities(v_done);
    perform public.count_list_sizes(v_lists);
  end if;
end $$;

-- Which things of a list may go into files: nobody ever did anything with them. Every table that points at a thing is
-- looked at, also one that comes later.
create function public.shelf_ready(p_list bigint, p_ids bigint[] default null) returns setof bigint language plpgsql stable security definer set search_path to '' as $$
declare v text := ''; t record;
begin
  for t in select c.conrelid::regclass::text as tab, a.attname as col from pg_catalog.pg_constraint c join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.confrelid = 'public.entities'::regclass and (c.conrelid::regclass::text, a.attname::text) not in
        (('containment_edges', 'child_id'), ('public.containment_edges', 'child_id'), ('list_members', 'entity_id'), ('public.list_members', 'entity_id'), ('list_member_places', 'entity_id'), ('public.list_member_places', 'entity_id')) loop
    v := v || format(' and not exists (select 1 from %s x where x.%I = e.id)', case when t.tab like '%.%' then t.tab else 'public.' || t.tab end, t.col);
  end loop;
  return query execute 'select e.id from public.list_members m join public.entities e on e.id = m.entity_id
    where m.list_id = $1 and ($2 is null or m.entity_id = any ($2)) and not m.excluded and m.rank is null and m.note is null and m.which is null and not m.hosts
      and e.status = ''active'' and e.created_by is null and e.summary is null and e.overrides = ''{}'' and e.lat is not null and e.lng is not null and e.natural_key is not null and not e.attributes ? ''closed''
      and not exists (select 1 from public.list_members o where o.entity_id = e.id and o.list_id <> $1)
      and not exists (select 1 from public.containment_edges g where g.child_id = e.id and g.kind <> ''geographic'')
      and not exists (select 1 from public.double_pairs d where (d.a_source, d.a_key) = (e.source, e.natural_key) or (d.b_source, d.b_key) = (e.source, e.natural_key))' || v using p_list, p_ids;
end $$;

-- New files are there. Everything in them still stands in the database, or was in the files before.
create function public.shelf_open(p_list bigint, p_release text, p_ids bigint[], p_places bigint[]) returns int language plpgsql security definer set search_path to '' as $$
declare v_ids int8multirange; v_off int8multirange; n int;
begin
  if exists (select 1 from public.lists l where l.id = p_list and (not l.is_official or l.visibility <> 'public' or not l.yours_first and l.show_total is null)) then raise exception 'Not a catalogue that everybody can see'; end if;
  perform 1 from public.shelves where list_id = p_list for update;
  select range_agg(int8range(i, i, '[]')) into v_ids from unnest(p_ids) i;
  select coalesce(range_agg(int8range(e.id, e.id, '[]')), '{}') into v_off from public.entities e where e.id = any (p_ids);
  if exists (select 1 from public.shelves h where h.list_id = p_list and not h.ids - h.off <@ v_ids) then raise exception 'The new files miss things that are only in the files'; end if;
  insert into public.shelves as h (list_id, release, ids, off, made_at) values (p_list, p_release, v_ids, v_off, now())
    on conflict (list_id) do update set release = excluded.release, ids = excluded.ids, off = excluded.off, made_at = excluded.made_at;
  delete from public.shelf_places where list_id = p_list;
  insert into public.shelf_places (list_id, place_id) select distinct p_list, p from unnest(p_places) p;
  select h.things into n from public.shelves h where h.list_id = p_list;
  return n;
end $$;

-- A few hundred at a time out of the database. Answers how many went: what somebody ticked or changed meanwhile stays.
create function public.shelf_step(p_list bigint, p_ids bigint[]) returns int language plpgsql security definer set search_path to '' as $$
declare h public.shelves; v bigint[]; n int;
begin
  select * into h from public.shelves s where s.list_id = p_list for update;
  v := array(select r from public.shelf_ready(p_list, p_ids) r join public.entities e on e.id = r where h.off @> r and e.updated_at < h.made_at);
  n := cardinality(v);
  if n = 0 then return 0; end if;
  insert into public.shelf_counts as c (list_id, place_id, things)
    select p_list, p.place_id, count(*)::int from public.list_member_places p where p.list_id = p_list and p.entity_id = any (v) group by 2
    on conflict (list_id, place_id) do update set things = c.things + excluded.things;
  -- First the count, so that the triggers on list_members count the same as before.
  update public.shelves set things = things + n, off = off - (select range_agg(int8range(i, i, '[]')) from unnest(v) i) where list_id = p_list;
  delete from public.list_member_places where entity_id = any (v);
  delete from public.containment_closure where descendant_id = any (v);
  delete from public.containment_edges where child_id = any (v);
  delete from public.list_members where list_id = p_list and entity_id = any (v);
  delete from public.entities where id = any (v);
  return n;
end $$;

-- What stands in the files per place, counted by whoever made them: puts a count right after places were merged or moved.
create function public.shelf_recount(p_list bigint, p_places bigint[], p_things int[]) returns void language plpgsql security definer set search_path to '' as $$
begin
  perform 1 from public.shelves where list_id = p_list for update;
  delete from public.shelf_counts where list_id = p_list;
  insert into public.shelf_counts (list_id, place_id, things) select p_list, p, n from unnest(p_places, p_things) u(p, n);
  delete from public.list_place_counts where list_id = p_list;
  insert into public.list_place_counts (list_id, place_id, members) select list_id, place_id, members from public.part_sizes where list_id = p_list;
  perform public.count_list_sizes(array[p_list]);
end $$;

revoke all on function public.shelf_state(), public.my_shelf_sees(), public.start_shelf(bigint, bigint), public.with_shelf(text, jsonb), public.shelf_mark(text), public.off_shelf(text[], text[]),
  public.shelf_ready(bigint, bigint[]), public.shelf_place_merged(), public.shelf_open(bigint, text, bigint[], bigint[]), public.shelf_step(bigint, bigint[]), public.shelf_recount(bigint, bigint[], int[]) from public, anon, authenticated;
grant execute on function public.shelf_state(), public.start_shelf(bigint, bigint), public.my_shelf_sees(), public.with_shelf(text, jsonb) to anon, authenticated, service_role;
grant execute on function public.off_shelf(text[], text[]) to authenticated, service_role;
grant execute on function public.shelf_mark(text), public.shelf_ready(bigint, bigint[]), public.shelf_open(bigint, text, bigint[], bigint[]), public.shelf_step(bigint, bigint[]), public.shelf_recount(bigint, bigint[], int[]) to service_role;
