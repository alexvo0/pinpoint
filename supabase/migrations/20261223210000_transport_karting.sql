-- Transport (airports, airlines, plane types) under Travel and karting tracks under Sports (Alex, 23 Dec 2026).
-- Logging an airport or an airline does not tick its country or city: changing planes is not a visit, and
-- flying KLM is not being in the Netherlands. They are still grouped and
-- searched by country, so where it is lives in entity_locations and not in containment_edges, which is what
-- every count of logs follows.
set lock_timeout = '8s';

alter table public.entity_types add column ticks_places boolean not null default true;
comment on column public.entity_types.ticks_places is
  'False: a log does not count for the country or city the thing is in. The place is in entity_locations.';

create table public.entity_locations (
  entity_id bigint not null references public.entities(id) on delete cascade,
  place_id bigint not null references public.entities(id) on delete cascade,
  primary key (entity_id, place_id)
);
create index entity_locations_place_idx on public.entity_locations (place_id);
alter table public.entity_locations enable row level security;
create policy "entity_locations are public" on public.entity_locations for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.entity_locations from anon, authenticated;
grant select on public.entity_locations to anon, authenticated;

-- Every writer of places (imports, the back-end, people's own lists) goes through containment_edges. For a
-- thing that does not tick places, the edge to a place becomes its location instead.
create or replace function public.keep_location_apart() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'geographic'
     and exists (select 1 from public.entities e join public.entity_types t on t.id = e.entity_type_id
                 where e.id = new.child_id and not t.ticks_places)
     and exists (select 1 from public.entities p join public.entity_types t on t.id = p.entity_type_id
                 where p.id = new.parent_id and t.key in ('country', 'territory', 'city', 'continent')) then
    insert into public.entity_locations (entity_id, place_id) values (new.child_id, new.parent_id)
      on conflict do nothing;
    return null;
  end if;
  return new;
end $$;
revoke execute on function public.keep_location_apart() from public, anon, authenticated;
create trigger containment_edges_location before insert on public.containment_edges
  for each row execute function public.keep_location_apart();

-- A thing that moves to another category (edit, merge or undo in the back-end) takes its place along:
-- from an edge that counts to a location, or back.
create or replace function public.move_locations() returns trigger
language plpgsql security definer set search_path = '' as $$
declare off bigint[]; back bigint[];
begin
  select array_agg(n.id) filter (where not b.ticks_places), array_agg(n.id) filter (where b.ticks_places)
    into off, back
  from new_rows n
  join old_rows o on o.id = n.id and o.entity_type_id <> n.entity_type_id
  join public.entity_types a on a.id = o.entity_type_id
  join public.entity_types b on b.id = n.entity_type_id and b.ticks_places <> a.ticks_places;
  if off is null and back is null then return null; end if;

  with gone as (
    delete from public.containment_edges ce using public.entities p, public.entity_types t
    where ce.child_id = any(off) and ce.kind = 'geographic' and p.id = ce.parent_id and t.id = p.entity_type_id
      and t.key in ('country', 'territory', 'city', 'continent')
    returning ce.child_id, ce.parent_id
  )
  insert into public.entity_locations (entity_id, place_id) select child_id, parent_id from gone on conflict do nothing;

  with gone as (delete from public.entity_locations where entity_id = any(back) returning entity_id, place_id)
  insert into public.containment_edges (child_id, parent_id, kind)
  select entity_id, place_id, 'geographic' from gone on conflict do nothing;

  off := coalesce(off, '{}') || coalesce(back, '{}');
  perform public.refresh_entities(off);
  perform public.recompute_touched(off);
  return null;
end $$;
revoke execute on function public.move_locations() from public, anon, authenticated;
create trigger entities_move_locations after update on public.entities
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.move_locations();

-- The places of a list, the countries of a thing and the back-end's country field read locations too.
do $$
declare d text; f text;
  tail text := 'join public.containment_closure cg on cg.descendant_id = ck.descendant_id and cg.kind = ''geographic'' and cg.depth > 0;';
begin
  foreach f in array array['public.refresh_list_member_places()', 'public.refresh_entities(bigint[])', 'public.refresh_list(bigint)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if strpos(d, tail) = 0 then raise exception '% has changed', f; end if;
    execute replace(d, tail, rtrim(tail, ';') || '
  union
  select m.list_id, m.entity_id, cl.ancestor_id
  from m
  join public.entity_locations el on el.entity_id = m.entity_id
  join public.containment_closure cl on cl.descendant_id = el.place_id and cl.kind = ''geographic'';');
  end loop;

  d := pg_get_functiondef('public.thing_countries(bigint)'::regprocedure);
  if strpos(d, 'where c.id in (') = 0 then raise exception 'thing_countries has changed'; end if;
  execute replace(d, 'where c.id in (', 'where c.id in (
    select el.place_id from public.entity_locations el where el.entity_id = p_id
    union all');

  d := pg_get_functiondef('public.entity_country_codes(bigint)'::regprocedure);
  if strpos(d, 'where ce.child_id = p_id and ce.kind = ''geographic'';') = 0 then raise exception 'entity_country_codes has changed'; end if;
  execute replace(d, 'from public.containment_edges ce',
    'from (select child_id, parent_id, kind from public.containment_edges
        union all select entity_id, place_id, ''geographic''::public.containment_kind from public.entity_locations) ce');

  d := pg_get_functiondef('public.write_entity_fields(bigint, jsonb)'::regprocedure);
  if strpos(d, 'delete from public.containment_edges ce using public.entities c') = 0 then raise exception 'write_entity_fields has changed'; end if;
  execute replace(d, 'delete from public.containment_edges ce using public.entities c',
    'delete from public.entity_locations where entity_id = p_id;
      delete from public.containment_edges ce using public.entities c');
end $$;

-- Categories. Transport is the category people see; airports, airlines and plane types show under it.
insert into public.entity_types (key, name, plural, primitive, repeatable, status_labels, icon, hue) values
  ('transport', 'Transport', 'things', 'place', true, '{"logged":"Done","wishlisted":"For later"}', 'AirplaneTilt', 'travel'),
  ('karting_track', 'Karting track', 'karting tracks', 'place', true, '{"logged":"Driven","wishlisted":"Want to drive"}', 'FlagCheckered', 'motor')
on conflict (key) do nothing;
insert into public.entity_types (key, name, plural, primitive, repeatable, status_labels, icon, hue, shown_under_id, ticks_places)
select v.key, v.name, v.plural, v.primitive::public.entity_primitive, true, v.labels::jsonb, 'AirplaneTilt', 'travel', t.id, v.ticks
from (values
  ('airport', 'Airport', 'airports', 'place', '{"logged":"Been","wishlisted":"Want to go"}', false),
  ('airline', 'Airline', 'airlines', 'work', '{"logged":"Flown","wishlisted":"Want to fly"}', false),
  ('plane_type', 'Plane type', 'plane types', 'product', '{"logged":"Flown","wishlisted":"Want to fly"}', true)
) as v(key, name, plural, primitive, labels, ticks)
cross join public.entity_types t where t.key = 'transport'
on conflict (key) do nothing;

insert into public.entity_type_themes (entity_type_id, theme_id)
select t.id, h.id from (values ('transport', 'travel'), ('airport', 'travel'), ('airline', 'travel'), ('plane_type', 'travel'), ('karting_track', 'sports')) as v(type_key, theme_key)
join public.entity_types t on t.key = v.type_key join public.themes h on h.key = v.theme_key
on conflict do nothing;

-- New log details (register: add them to the log fields register doc too).
insert into public.log_field_defs (key, label, input_type, storage, column_name, options, description) values
  ('flight', 'You', 'select', 'fields', null, '["Flew from here","Flew to here","Changed planes"]', 'Airports. Stored in logs.fields.flight.'),
  ('cabin', 'Class', 'select', 'fields', null, '["Economy","Premium economy","Business","First"]', 'Airlines. Stored in logs.fields.cabin.'),
  ('version', 'Version', 'select', 'fields', null, '[]', 'Plane types: choices from entities.attributes.versions. Stored in logs.fields.version.'),
  ('lap_time', 'Best lap', 'text', 'fields', null, '[]', 'Karting tracks. Stored in logs.fields.lap_time.')
on conflict (key) do nothing;

insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, label_override)
select t.id, s.field_key, s.placement, s.position, s.label
from (values
  ('airport', 'date', 'first', 1, null), ('airport', 'flight', 'first', 2, null), ('airport', 'note', 'button', 3, null),
  ('airport', 'photos', 'button', 4, null), ('airport', 'companions', 'button', 5, null), ('airport', 'visibility', 'button', 6, null),
  ('airline', 'date', 'first', 1, null), ('airline', 'cabin', 'first', 2, null), ('airline', 'rating', 'first', 3, null),
  ('airline', 'note', 'button', 4, null), ('airline', 'visibility', 'button', 5, null),
  ('plane_type', 'date', 'first', 1, null), ('plane_type', 'version', 'first', 2, null), ('plane_type', 'stand', 'button', 3, 'Seat'),
  ('plane_type', 'photos', 'button', 4, null), ('plane_type', 'note', 'button', 5, null), ('plane_type', 'visibility', 'button', 6, null),
  ('karting_track', 'date', 'first', 1, null), ('karting_track', 'lap_time', 'first', 2, null), ('karting_track', 'rating', 'first', 3, null),
  ('karting_track', 'photos', 'button', 4, null), ('karting_track', 'companions', 'button', 5, null), ('karting_track', 'note', 'button', 6, null),
  ('karting_track', 'visibility', 'button', 7, null)
) as s(type_key, field_key, placement, position, label)
join public.entity_types t on t.key = s.type_key
on conflict do nothing;

-- One list each. The import "Load catalogues" fills them on the same merge.
insert into public.catalogues (key, name, entity_type_id, size_class)
select v.key, v.name, t.id, v.size::public.catalogue_size_class
from (values ('airports', 'Airports', 'airport', 'large'), ('airlines', 'Airlines', 'airline', 'large'),
  ('plane_types', 'Plane types', 'plane_type', 'finite'), ('karting_tracks', 'Karting tracks', 'karting_track', 'large')) as v(key, name, type_key, size)
join public.entity_types t on t.key = v.type_key
on conflict (key) do nothing;
insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility)
select c.id, c.name, replace(c.key, '_', '-'), 'manual', true, 'public'
from public.catalogues c where c.key in ('airports', 'airlines', 'plane_types', 'karting_tracks')
  and not exists (select 1 from public.lists l where l.catalogue_id = c.id);

-- The diary and For later read the place of a thing as well.
do $$ declare d text := pg_get_functiondef('public.my_logs_page(text,text,text,int,int,text)'::regprocedure); a text := 'select o.entity_id, o.entity_id as spot from base o
      union';
b text := 'where cc.descendant_id = page.entity_id and cc.kind = ''geographic'' and cc.depth > 0 order by cc.depth, c.id limit 1))
      ) order by';
begin
  if strpos(d, a) = 0 or strpos(d, b) = 0 then raise exception 'my_logs_page has changed'; end if;
  d := replace(d, a, a || '
      select b.entity_id, el.place_id from base b join public.entity_locations el on el.entity_id = b.entity_id
      union');
  execute replace(d, b, 'where cc.descendant_id = page.entity_id and cc.kind = ''geographic'' and cc.depth > 0 order by cc.depth, c.id limit 1),
          (select c.canonical_name from public.entity_locations el join public.entities c on c.id = el.place_id where el.entity_id = page.entity_id))
      ) order by');
end $$;

-- Which parts fit you, in "What do you follow?": where you logged counts here too.
do $$
declare d text := pg_get_functiondef('public.my_follow_choices(bigint,bigint,text,text)'::regprocedure);
  a text := 'select cc.ancestor_id as part_id, count(distinct l.entity_id) as n
    from public.logs l
    join public.containment_closure cc on cc.descendant_id = l.entity_id and cc.kind = ''geographic'' and cc.depth > 0';
begin
  if strpos(d, a) = 0 then raise exception 'my_follow_choices has changed'; end if;
  execute replace(d, a, 'select cc.ancestor_id as part_id, count(distinct l.entity_id) as n
    from public.logs l
    join (select descendant_id, ancestor_id from public.containment_closure where kind = ''geographic'' and depth > 0
          union all
          select el.entity_id, g.ancestor_id from public.entity_locations el
          join public.containment_closure g on g.descendant_id = el.place_id and g.kind = ''geographic'') cc
      on cc.descendant_id = l.entity_id');
end $$;
