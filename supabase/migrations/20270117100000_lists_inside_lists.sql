-- A small list can stand inside a bigger one (Alex, 29 Dec 2026): Booker inside Books, Grand Slams inside Tennis tournaments.
-- It stays a list with its own page, count and followers; `part_of_id` only says where people meet it.
set local lock_timeout = '8s';

alter table public.lists
  add column part_of_id bigint references public.lists(id) on delete set null,
  add column famous boolean not null default false,
  add constraint lists_part_of_other check (part_of_id <> id);
create index lists_part_of_idx on public.lists (part_of_id) where part_of_id is not null;
comment on column public.lists.part_of_id is 'The bigger list of ours that holds the same things and more: Books, for Booker. Set in the back-end.';
comment on column public.lists.famous is 'Known by its own name: always shown in Explore, also without followers. Only says something for a list inside another.';

-- A type that is a list by itself ("Grand Slam"): that list is what people see and follow, never the type.
alter table public.category_types add column list_id bigint references public.lists(id) on delete set null;
create index category_types_list_idx on public.category_types (list_id) where list_id is not null;

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.put_in('public.explore_lists()', $q$n.members >= 3 and n.place_id >= 1000000000000),$q$, $q$n.members >= 3 and n.place_id >= 1000000000000 and t.list_id is null),$q$);
select pg_temp.put_in('public.explore_lists()', $q$'words', l.words, 'featured',$q$, $q$'words', l.words, 'part_of', l.part_of_id, 'famous', nullif(l.famous, false), 'featured',$q$);
select pg_temp.put_in('public.list_facts(bigint,bigint)', $q$where n.id = t.id)) order by$q$, $q$where n.id = t.id),
                     'list', (select b.slug from public.category_types k join public.lists b on b.id = k.list_id where k.id = t.id)) order by$q$);
select pg_temp.put_in('public.list_type_parts(bigint)', 'where l.id = p_list and', 'where l.id = p_list and t.list_id is null and');

-- ── The back-end ─────────────────────────────────────────────────────────
select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)', $q$'show_total', l.show_total,$q$, $q$'show_total', l.show_total, 'famous', l.famous, 'part_of_id', l.part_of_id::text,
      -- Which lists it can stand in: ours, and none that stands in another itself. Nothing when lists stand in this one.
      'could_be_in', case when l.is_official and not exists (select 1 from public.lists i where i.part_of_id = l.id) then (
        select coalesce(jsonb_agg(jsonb_build_object('id', b.id::text, 'name', b.name) order by b.name), '[]') from public.lists b
        where b.is_official and b.visibility = 'public' and b.derived_from_entity_id is null and b.part_of_id is null and b.id <> l.id) end,$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$'follow_parts', 'words')) then$q$, $q$'follow_parts', 'words', 'part_of_id', 'famous')) then$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$  if v_changed ? 'name' and length($q$, $q$  if (v_changed ->> 'part_of_id') is not null and (not l.is_official or exists (select 1 from public.lists i where i.part_of_id = p_id)
      or not exists (select 1 from public.lists b where b.id = (v_changed ->> 'part_of_id')::bigint and b.id <> p_id and b.is_official and b.part_of_id is null)) then
    raise exception 'A list can stand inside one of ours that isn''t inside another itself'; end if;
  if v_changed ? 'name' and length($q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$    picked = case$q$, $q$    part_of_id = case when v_changed ? 'part_of_id' then (v_changed ->> 'part_of_id')::bigint else part_of_id end,
    famous = case when v_changed ? 'famous' then coalesce((v_changed ->> 'famous')::boolean, false) else famous end,
    picked = case$q$);

-- What stands on a small list is on its bigger one too (Alex, 29 Dec 2026): a few arenas and museums were missing there.
-- What was taken off the bigger one, or is a guest there (Ellis Park, for cricket), stays as it is.
create function public.fill_bigger(p_list bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  with added as (insert into public.list_members (list_id, entity_id, pinned)
    select distinct l.part_of_id, m.entity_id, true from public.lists l join public.list_members m on m.list_id = l.id and not m.excluded
    where l.part_of_id is not null and (p_list is null or l.id = p_list)
      and not exists (select 1 from public.list_members o where o.list_id = l.part_of_id and o.entity_id = m.entity_id)
    on conflict do nothing returning entity_id)
  select array_agg(entity_id) into v_ids from added;
  if v_ids is not null then perform public.refresh_entities(v_ids); end if;
end $$;
revoke all on function public.fill_bigger(bigint) from public, anon, authenticated;
grant execute on function public.fill_bigger(bigint) to service_role;
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$  v_edit := public.note_edit('edit_list', null, p_id$q$, $q$  if v_changed ? 'part_of_id' then perform public.fill_bigger(p_id); end if;
  v_edit := public.note_edit('edit_list', null, p_id$q$);

-- ── The badge of a short list ────────────────────────────────────────────
-- Which short list (2 to 12 things) moved because of this one new tick, the nearest to its end first. Null when none did.
-- Asked by the device after a tick is saved, so nothing waits for it.
create function public.my_badge_of(p_entity bigint) returns jsonb
language sql stable set search_path = '' as $$
  with thing as (
    select coalesce((select m.surviving_id from public.entity_merges m where m.merged_id = p_entity and m.unmerged_at is null), p_entity) as id
  ), up as materialized (
    select distinct c.ancestor_id as id from public.containment_closure c where c.descendant_id = (select id from thing)
  ), short as materialized (
    select l.id, l.name, l.slug, l.icon, l.hue, l.catalogue_id, m.entity_id
    from up join public.list_members m on m.entity_id = up.id and not m.excluded
    join public.list_sizes z on z.list_id = m.list_id and z.members between 2 and 12
    join public.lists l on l.id = m.list_id and not l.yours_first and l.show_total is not false and l.derived_from_entity_id is null
    where (l.is_official and l.visibility = 'public') or exists (select 1 from public.list_follows f where f.user_id = (select auth.uid()) and f.list_id = l.id and f.way is null)
  ), mine as materialized (
    -- Counted before through another log: then nothing moved.
    select s.entity_id from (select distinct entity_id from short) s
    where (select count(*) from (select distinct r.log_id from public.log_reach r where r.user_id = (select auth.uid()) and r.status = 'logged'
      and exists (select 1 from public.containment_closure c where c.ancestor_id = s.entity_id and c.descendant_id = r.entity_id offset 0) limit 2) x) = 1
  ), moved as materialized (select distinct s.id, s.name, s.slug, s.icon, s.hue, s.catalogue_id from short s join mine using (entity_id))
  select jsonb_build_object('id', m.id::text, 'name', m.name, 'slug', m.slug, 'icon', m.icon, 'hue', m.hue, 'done', p.done, 'total', p.total,
    'category', (select t.key from public.catalogues c join public.entity_types t on t.id = c.entity_type_id where c.id = m.catalogue_id))
  from moved m join public.my_lists_progress_in_parts(array(select id from moved)) p on p.list_id = m.id
  where p.done > 0
  order by p.total - p.done, p.total, m.id limit 1
$$;
revoke all on function public.my_badge_of(bigint) from public, anon;
grant execute on function public.my_badge_of(bigint) to authenticated;

-- ── What we have ─────────────────────────────────────────────────────────
-- Grand Slams was only a type of Tennis tournaments. It becomes a list with a catalogue of its own, so a load of the tournaments never touches it.
do $$
declare v_big public.lists; v_type public.category_types; v_cat int; v_new bigint;
begin
  select * into v_big from public.lists where slug = 'tennis-tournaments' and is_official;
  if v_big.id is null or exists (select 1 from public.lists where slug = 'grand-slams') then return; end if;
  select t.* into v_type from public.category_types t join public.catalogues c on c.id = v_big.catalogue_id and c.entity_type_id = t.entity_type_id where t.key = 'level' and t.value = 'grand slam';
  if v_type.id is null then return; end if;
  insert into public.catalogues (key, name, entity_type_id, size_class, attribution, licence, source_url)
    select 'grand_slams', 'Grand Slams', c.entity_type_id, c.size_class, c.attribution, c.licence, c.source_url from public.catalogues c where c.id = v_big.catalogue_id returning id into v_cat;
  insert into public.lists (catalogue_id, name, slug, description, kind, visibility, is_official, default_order, category_id, picked, famous, part_of_id, tick_word, icon, hue)
    values (v_cat, 'Grand Slams', 'grand-slams', 'The four biggest tennis tournaments', 'manual', 'public', true, 'az', v_big.category_id, false, true, v_big.id, v_big.tick_word, coalesce(v_big.icon, 'TennisBall'), coalesce(v_big.hue, 'nature')) returning id into v_new;
  insert into public.list_members (list_id, entity_id, pinned)
    select v_new, p.entity_id, true from public.list_member_places p join public.list_members m on m.list_id = p.list_id and m.entity_id = p.entity_id and not m.excluded
    where p.list_id = v_big.id and p.place_id = v_type.id;
  perform public.refresh_list(v_new);
  update public.category_types set list_id = v_new where id = v_type.id;
  -- Who followed the type follows the list from now on.
  insert into public.list_follows (user_id, list_id, position)
    select c.user_id, v_new, (select coalesce(max(f.position), 0) + 1 from public.list_follows f where f.user_id = c.user_id)
    from public.list_part_choices c where c.list_id = v_big.id and c.part_id = v_type.id and c.shown on conflict do nothing;
  delete from public.list_part_choices where list_id = v_big.id and part_id = v_type.id;
end $$;

-- A badge in the grey of "something else" says little.
update public.lists set icon = 'Globe', hue = 'travel' where slug = 'continents' and is_official and icon is null and hue is null;

update public.lists l set part_of_id = b.id, famous = x.famous
from (values ('booker-prize-winners', 'books', true), ('womens-prize-for-fiction-winners', 'books', false), ('pulitzer-prize-for-fiction-winners', 'books', false), ('international-booker-prize-winners', 'books', false),
  ('best-picture-winners', 'films', true), ('olivier-best-new-play-winners', 'plays', false), ('european-museum-of-the-year-winners', 'museums', false), ('european-capitals-of-culture', 'cities', false),
  -- The sports lists too (Alex, 29 Dec 2026). Basketball venues may not be live yet: then NBA arenas is put inside it in the back-end.
  ('formula-1-circuits', 'race-tracks', true), ('nfl-stadiums', 'american-football-venues', true), ('mlb-ballparks', 'baseball-venues', true), ('nba-arenas', 'basketball-venues', true),
  ('nhl-arenas', 'ice-hockey-venues', true), ('test-cricket-grounds', 'cricket-venues', true)) x(slug, big, famous)
join public.lists b on b.slug = x.big and b.is_official
where l.slug = x.slug and l.is_official and l.id <> b.id;

select public.fill_bigger();
