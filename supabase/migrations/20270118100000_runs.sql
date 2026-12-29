-- One catalogue of runs, with a filter on the distance, and World Marathon Majors and SuperHalfs inside it (Alex, 29 Dec 2026).
-- The runs themselves wait in the back-end; this makes the filter, the question about the time, and lets a draft say where it stands.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── Distance ─────────────────────────────────────────────────────────────
-- A filter only, so nothing can be followed: hundreds of marathons is no list anybody finishes. Runs are of kind event.
insert into public.category_facts (entity_type_id, key, own_name, follow_only, position)
  select id, 'distance', '{} runs', '{}', 2 from public.entity_types where key = 'event' on conflict do nothing;
insert into public.category_types (entity_type_id, key, value, name, own_name)
  select t.id, 'distance', lower(v.name), v.name, v.own_name from public.entity_types t
  cross join (values ('Marathon', 'Marathons'), ('Half marathon', 'Half marathons'), ('10 km', '10 km runs'), ('10 miles', '10 mile runs'), ('Ultramarathon', 'Ultramarathons'), ('Other', 'Other distances')) v(name, own_name)
  where t.key = 'event' on conflict do nothing;

-- The one run we have already, from The Modern Season. As if changed by hand, so a load of that list leaves it.
update public.entities set attributes = attributes || '{"distance": "Marathon", "km": 42.2}', overrides = overrides || '{"a.distance": null, "a.km": null}'
  where source = 'curated' and natural_key = 'event/london-marathon' and not attributes ? 'distance';

-- "8 runs" in Explore, where the kind would say "8 events".
update public.entity_types set plural = 'runs' where key = 'running' and coalesce(plural, 'things') = 'things';

-- What the name of a run says about its distance, for one that somebody adds. Null when it doesn't say.
create function public.run_distance(p_name text) returns text language sql immutable set search_path = '' as $$
  select case when n ~ '\m(half|halve|21 ?km?)\M|halfmarathon|halbmarathon|semi-?marathon|media marat|mezza marat|meia marat' then 'Half marathon'
    when n ~ 'ultra|\m(50|100) ?(km?|miles?)\M' then 'Ultramarathon'
    when n ~ '\m10 ?km?\M' then '10 km'
    when n ~ '\m10 ?miles?\M' then '10 miles'
    when n ~ 'marat(h)?on' then 'Marathon' end
  from (select lower(public.f_unaccent(p_name)) as n) x
$$;
revoke all on function public.run_distance(text) from public, anon, authenticated;

select pg_temp.put_in('public.my_add_missing(uuid,bigint,jsonb,text,boolean)', $q$    v_city := public.city_for_new($q$, $q$    if l.category_id = (select id from public.entity_types where key = 'running') then
      update public.entities set attributes = attributes || jsonb_strip_nulls(jsonb_build_object('distance', public.run_distance(canonical_name))) where id = v_id; end if;
    v_city := public.city_for_new($q$);

-- ── How fast ─────────────────────────────────────────────────────────────
insert into public.log_field_defs (key, label, input_type, storage, column_name, options, description) values
  ('finish_time', 'Finish time', 'text', 'fields', null, '[]', 'Runs. Asked by the lists of runs, not by every event. Stored in logs.fields.finish_time.') on conflict do nothing;

-- ── A draft says where it stands ─────────────────────────────────────────
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$  if d.list_id is null then
    c :=$q$, $q$  -- The bigger list first, or the small one would stand by itself.
  if d.about ? 'part_of' and not exists (select 1 from public.lists b where b.slug = d.about ->> 'part_of' and b.is_official and b.visibility = 'public' and b.part_of_id is null) then
    raise exception 'Put % live first: this list stands inside it',
      coalesce((select '"' || x.name || '"' from public.list_drafts x where public.slugify(x.name) = d.about ->> 'part_of' and x.status = 'waiting' limit 1), 'the bigger list'); end if;
  if d.list_id is null then
    c :=$q$);
select pg_temp.put_in('public.admin_draft_start(bigint,boolean)', $q$returning id into v_list;
    update public.list_drafts set list_id = v_list where id = p_id;$q$, $q$returning id into v_list;
    update public.lists set tick_word = d.about ->> 'tick_word', takes_missing = coalesce((d.about ->> 'takes_missing')::boolean, false), famous = coalesce((d.about ->> 'famous')::boolean, false),
      part_of_id = (select b.id from public.lists b where b.slug = d.about ->> 'part_of') where id = v_list;
    insert into public.list_log_fields (list_id, field_key, placement, position)
      select v_list, f.key, 'button', 10 + a.nr from jsonb_array_elements_text(d.about -> 'asks') with ordinality a(key, nr) join public.log_field_defs f on f.key = a.key;
    update public.list_drafts set list_id = v_list where id = p_id;$q$);
select pg_temp.put_in('public.admin_draft_step(bigint,integer)', $q$is_official = true where id = d.list_id; end if;$q$, $q$is_official = true where id = d.list_id; perform public.fill_bigger(d.list_id); end if;$q$);
