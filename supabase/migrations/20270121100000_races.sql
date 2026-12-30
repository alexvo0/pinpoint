-- Triathlons, Hyrox, sportives, swims and ski marathons (Alex, 30 Dec 2026). What Runs does goes for every list that asks a finish time:
-- a tick on it means somebody took part. So a list of sportives and one of professional races can both stand under Cycling.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── Categories. What stands in them is an event, a kind we have. Cycling and Skiing are there already.
insert into public.entity_types (key, name, plural, primitive, icon, hue, words, heading, used_for, counted, repeatable, status_labels) values
  ('triathlon', 'Triathlon', 'triathlons', 'event', 'Medal', 'travel', 'triathlon, triathlons, ironman, iron man, half ironman, challenge', 'Triathlon', 'lists', 'done', true, '{"logged": "Finished", "wishlisted": "Want to do it"}'),
  ('fitness_racing', 'Fitness racing', 'races', 'event', 'Barbell', 'motor', 'fitness, hyrox, gym, fitness race', 'Fitness racing', 'lists', 'done', true, '{"logged": "Finished", "wishlisted": "Want to do it"}'),
  ('swimming', 'Swimming', 'swims', 'event', 'PersonSimpleSwim', 'travel', 'swimming, swim, open water, channel swim', 'Swimming', 'lists', 'done', true, '{"logged": "Finished", "wishlisted": "Want to swim it"}')
on conflict (key) do nothing;
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t join public.themes h on h.key = 'sports' where t.key in ('triathlon', 'fitness_racing', 'swimming') on conflict do nothing;

insert into public.category_types (entity_type_id, key, value, name, own_name)
  select t.id, 'distance', lower(v.name), v.name, v.own_name from public.entity_types t
  cross join (values ('Sprint distance', 'Sprint triathlons'), ('Olympic distance', 'Olympic distance triathlons'), ('Middle distance', 'Middle distance triathlons'), ('Full distance', 'Full distance triathlons')) v(name, own_name)
  where t.key = 'event' on conflict do nothing;

-- ── Hyrox: times only compare within a division.
insert into public.log_field_defs (key, label, input_type, storage, column_name, options, description) values
  ('division', 'Division', 'select', 'fields', null, '["Open", "Pro", "Doubles", "Relay"]', 'Hyrox. Asked by its list, not by every event. Stored in logs.fields.division.') on conflict do nothing;

-- ── Took part goes by the list, no longer by its category.
create or replace function public.venue_lists() returns table (list_id bigint, category text)
language sql stable security definer set search_path = '' as $$
  select l.id, case when t.key = 'stadium' then k.key
      when exists (select 1 from public.list_log_fields f where f.list_id = l.id and f.field_key = 'finish_time') then 'took_part' else 'watched' end from public.lists l
  join public.catalogues c on c.id = l.catalogue_id
  join public.entity_types t on t.id = c.entity_type_id and t.key in ('stadium', 'event')
  left join public.entity_types k on k.id = l.category_id
  where l.owner_id is null and l.left_at is null and (t.key = 'event' or k.id is not null)
$$;
comment on function public.venue_lists() is 'Our lists of venues with the category they are about, and those of events: took_part when they ask a finish time, else watched. Things on them ask what somebody saw or did.';
select pg_temp.put_in('public.log_took_part()', $q$e.attributes ? 'distance'$q$, $q$e.attributes ?| array['distance', 'sport']$q$);

-- What we know of a race that somebody adds: its sport, and the distance they said or its name says.
create function public.race_facts(p_list bigint, p_name text, p_said text default null) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(case k.key
    when 'running' then jsonb_build_object('distance', coalesce(s.name, public.run_distance(p_name)))
    when 'triathlon' then jsonb_build_object('sport', k.key, 'distance', coalesce(s.name, case
      when p_name ~* '70\.3|\m(half|middle|113)\M' then 'Middle distance' when p_name ~* 'ironman|\m(full|long|226)\M' then 'Full distance'
      when p_name ~* 'sprint' then 'Sprint distance' when p_name ~* 'olympi' then 'Olympic distance' end))
    else jsonb_build_object('sport', coalesce(k.key, 'any')) end)
  from public.lists l left join public.entity_types k on k.id = l.category_id
  left join public.category_types s on s.key = 'distance' and s.name = p_said and s.entity_type_id = (select id from public.entity_types where key = 'event')
  where l.id = p_list and exists (select 1 from public.list_log_fields f where f.list_id = l.id and f.field_key = 'finish_time')
$$;
revoke all on function public.race_facts(bigint, text, text) from public, anon, authenticated;
select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', $q$    if l.category_id = (select id from public.entity_types where key = 'running') then
      update public.entities set attributes = attributes || jsonb_strip_nulls(jsonb_build_object('distance',
        -- What they said, else what the name says.
        coalesce((select c.name from public.category_types c where c.entity_type_id = v_type and c.key = 'distance' and c.name = p_item ->> 'distance'), public.run_distance(canonical_name)))) where id = v_id; end if;$q$,
  $q$    update public.entities set attributes = attributes || public.race_facts(l.id, canonical_name, p_item ->> 'distance') where id = v_id and public.race_facts(l.id, canonical_name) is not null;$q$);
select pg_temp.put_in('public.my_import(uuid,bigint,jsonb,text,bigint[])', $q$          if l.category_id = (select id from public.entity_types where key = 'running') then
            update public.entities set attributes = attributes || jsonb_strip_nulls(jsonb_build_object('distance', public.run_distance(canonical_name))) where id = v_id; end if;$q$,
  $q$          update public.entities set attributes = attributes || public.race_facts(l.id, canonical_name) where id = v_id and public.race_facts(l.id, canonical_name) is not null;$q$);

-- ── A draft can name its themes, for a list of several sports (Swedish Classic) that no category fits.
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$    insert into public.list_log_fields (list_id, field_key, placement, position)$q$, $q$    insert into public.list_themes (list_id, theme_id) select v_list, h.id from public.themes h where d.about -> 'themes' ? h.key;
    insert into public.list_log_fields (list_id, field_key, placement, position)$q$);
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$d.about ->> 'order', g.id, g.icon,$q$, $q$d.about ->> 'order', g.id, coalesce(d.about ->> 'icon', g.icon),$q$);

-- ── Small sets across sports (London Classics, Swedish Classic) stay in the background (Alex, 30 Dec 2026: "Should something so small
-- even need its own list? Maybe in background?"). Nobody has to follow one: its badge grows with what somebody logs anywhere.
alter table public.lists add column quiet boolean not null default false;
comment on column public.lists.quiet is 'Only a badge: not in Explore or the first minutes. Found by its name, on the page of its things, and by itself from the second one somebody did.';
select pg_temp.put_in('public.explore_lists()', $q$'famous', nullif(l.famous, false),$q$, $q$'famous', nullif(l.famous, false), 'quiet', nullif(l.quiet, false),$q$);
select pg_temp.put_in('public.admin_list(bigint,text,text,integer,integer)', $q$'bigger', l.bigger,$q$, $q$'bigger', l.bigger, 'quiet', l.quiet,$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$'bigger')) then$q$, $q$'bigger', 'quiet')) then$q$);
select pg_temp.put_in('public.admin_save_list(bigint,jsonb)', $q$    picked = case when$q$, $q$    quiet = case when v_changed ? 'quiet' then coalesce((v_changed ->> 'quiet')::boolean, false) else quiet end,
    picked = case when$q$);
-- One thing done is the start of many sets, and its larger list says more then: a first London Marathon is about the Majors.
select pg_temp.put_in('public.my_badge_of(bigint)', $q$  where p.done > 0$q$, $q$  where p.done > case when (select l.quiet from public.lists l where l.id = m.id) then 1 else 0 end$q$);
-- A draft says so itself, and which words find it ("gran fondo" for sportives).
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$    insert into public.list_themes (list_id, theme_id) select v_list,$q$, $q$    update public.lists set quiet = coalesce((d.about ->> 'quiet')::boolean, false), words = coalesce(words, left(d.about ->> 'words', 300)), hue = coalesce(d.about ->> 'hue', hue) where id = v_list;
    insert into public.list_themes (list_id, theme_id) select v_list,$q$);
