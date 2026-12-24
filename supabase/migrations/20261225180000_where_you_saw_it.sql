set lock_timeout = '8s';
-- Attaching a venue, and at a festival the artists, to a log (Alex, 24 Dec 2026). The answer stays in logs.fields, so
-- the form, undo, export and logging without internet work as they did. log_links says which things those answers are:
-- they are ticked too, because you were there or saw them.

-- ── What people can fill in ──────────────────────────────────────────────────────────────────
insert into public.log_field_defs (key, label, input_type, storage, description) values
  ('acts', 'Who you saw', 'people', 'fields', 'Festivals. Stored in logs.fields.acts = [{"name", "id"}]; an artist with an id is ticked too (log_links).')
on conflict (key) do nothing;
-- The label was only right for musicals.
update public.entity_type_log_fields f set label_override = 'Theatre'
  from public.entity_types t where t.id = f.entity_type_id and f.field_key = 'venue' and f.label_override is null;
update public.log_field_defs set label = 'Where',
  description = 'Musicals (Theatre), artists (Venue) and lists whose maker asks where. Stored in logs.fields.venue = {"name", "city", "wikidata", "id", "in"}: id is the thing itself, in the city or country of a place we do not have; both are ticked too (log_links). Without either it is only words.'
  where key = 'venue';

insert into public.entity_types (key, name, plural, primitive, repeatable, status_labels, icon, hue, counted)
  values ('artist', 'Artist', 'artists', 'person', true, '{"logged":"Seen","wishlisted":"Want to see"}', 'MicrophoneStage', 'music', 'seen')
  on conflict (key) do nothing;
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, label_override)
  select t.id, d.key, d.place, d.pos, d.label
  from (values ('artist', 'venue', 'first', 1, 'Venue'), ('artist', 'date', 'first', 2, 'Date'), ('artist', 'companions', 'first', 3, 'Who with'), ('artist', 'rating', 'button', 4, null),
    ('artist', 'photos', 'button', 5, null), ('artist', 'note', 'button', 6, null), ('artist', 'visibility', 'button', 7, null),
    ('festival', 'acts', 'first', 2, null)) as d(type_key, key, place, pos, label)
  join public.entity_types t on t.key = d.type_key
  on conflict do nothing;
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t join public.themes h on h.key = 'music' where t.key = 'artist'
  on conflict do nothing;

-- ── The things in those answers ──────────────────────────────────────────────────────────────
create table public.log_links (
  log_id bigint not null references public.logs(id) on delete cascade,
  entity_id bigint not null references public.entities(id) on delete cascade,
  field text not null,
  user_id uuid not null,
  primary key (log_id, entity_id)
);
create index log_links_user_idx on public.log_links (user_id);
create index log_links_entity_idx on public.log_links (entity_id);
comment on table public.log_links is 'Things in the answers of a log: the venue of a concert, the artists of a festival. Kept by a trigger on logs, never written by hand. Who counts what somebody has done reads log_reach, not logs.';
alter table public.log_links enable row level security;
create policy "own log links" on public.log_links for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.log_links from anon, authenticated;
grant select on public.log_links to anon, authenticated;

create function public.keep_log_links() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_want jsonb;
begin
  if tg_op = 'UPDATE' then
    if new.fields is not distinct from old.fields and new.entity_id = old.entity_id then return null; end if;
    delete from public.log_links where log_id = new.id;
  end if;
  if not new.fields ?| array['venue', 'acts'] then return null; end if;
  select jsonb_agg(x) into v_want from (
    select 'venue' as field, coalesce(new.fields #>> '{venue,id}', new.fields #>> '{venue,in}') as id
    union all
    (select 'acts', a ->> 'id' from jsonb_array_elements(case when jsonb_typeof(new.fields -> 'acts') = 'array' then new.fields -> 'acts' else '[]' end) a limit 100)) x
  where x.id ~ '^\d{1,18}$';
  -- Only what this person can see: never somebody else's draft.
  insert into public.log_links (log_id, entity_id, field, user_id)
    select distinct on (e.id) new.id, e.id, w ->> 'field', new.user_id
    from jsonb_array_elements(coalesce(v_want, '[]')) w
    join public.entities e on e.id = public.resolve_entity((w ->> 'id')::bigint)
    where e.id <> new.entity_id and (e.status in ('active', 'unchecked') or e.status = 'draft' and e.created_by = new.user_id)
  on conflict do nothing;
  return null;
end $$;
revoke all on function public.keep_log_links() from public, anon, authenticated;
create trigger logs_keep_links after insert or update of fields, entity_id on public.logs for each row execute function public.keep_log_links();

-- Every log with the thing it is about, and once more per thing in its answers (linked). entity_id is what it ticks,
-- thing_id what the log is about; both follow merges.
create view public.log_reach with (security_invoker = true) as
  select l.id as log_id, l.user_id, coalesce(m.surviving_id, l.entity_id) as entity_id, coalesce(m.surviving_id, l.entity_id) as thing_id,
    l.status, l.visibility, l.mode, l.occurred_on, l.created_at, false as linked
  from public.logs l left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  union all
  select l.id, k.user_id, coalesce(m.surviving_id, k.entity_id), coalesce(o.surviving_id, l.entity_id),
    l.status, l.visibility, l.mode, l.occurred_on, l.created_at, true
  from public.log_links k join public.logs l on l.id = k.log_id and l.user_id = k.user_id
  left join public.entity_merges m on m.merged_id = k.entity_id and m.unmerged_at is null
  left join public.entity_merges o on o.merged_id = l.entity_id and o.unmerged_at is null;
revoke all on public.log_reach from anon, authenticated;
grant select on public.log_reach to anon, authenticated;

-- Your own things that are ticked by an answer, with the log that does it: "Johan Cruijff ArenA, through Jonas Brothers".
create function public.my_linked() returns table (entity_id bigint, thing_id bigint, last_at timestamptz, last_on date)
language sql stable rows 50 set search_path = '' as $$
  select r.entity_id, r.thing_id, max(r.created_at), max(r.occurred_on)
  from public.log_reach r
  where r.user_id = (select auth.uid()) and r.status = 'logged' and r.linked
  group by 1, 2
$$;
revoke all on function public.my_linked() from public;
grant execute on function public.my_linked() to anon, authenticated;

-- ── Counting ─────────────────────────────────────────────────────────────────────────────────
-- Changes pieces of a function that is there, old and new in turn, and stops when an old piece is not in it once.
create function pg_temp.patch(p_fn text, variadic p_pairs text[]) returns void
language plpgsql as $$
declare v text := pg_get_functiondef((select p.oid from pg_catalog.pg_proc p where p.proname = p_fn and p.pronamespace = 'public'::regnamespace));
begin
  for i in 1 .. cardinality(p_pairs) by 2 loop
    if (length(v) - length(replace(v, p_pairs[i], ''))) / length(p_pairs[i]) <> 1 then raise exception 'This is not once in %: %', p_fn, p_pairs[i]; end if;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute v;
end $$;

create or replace function public.my_reached_entities() returns table (entity_id bigint)
language sql stable rows 200 set search_path = '' as $$
  select distinct cc.ancestor_id
  from public.log_reach r
  join public.containment_closure cc on cc.descendant_id = r.entity_id
  where r.user_id = (select auth.uid()) and r.status = 'logged'
$$;

select pg_temp.patch('profile_stat_frames', $a$    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    join public.containment_closure cc on cc.descendant_id = coalesce(m.surviving_id, l.entity_id)$a$, $b$    from public.log_reach l
    join public.containment_closure cc on cc.descendant_id = l.entity_id$b$);

select pg_temp.patch('recompute_user_progress', $a$    from public.logs l
    left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
    cross join lateral (select c.ancestor_id from public.containment_closure c where c.descendant_id = coalesce(m.surviving_id, l.entity_id) offset 0) cc$a$, $b$    from public.log_reach l
    cross join lateral (select c.ancestor_id from public.containment_closure c where c.descendant_id = l.entity_id offset 0) cc$b$);

select pg_temp.patch('recompute_touched', $a$    union
    select user_id from public.user_list_progress$a$, $b$    union
    -- Through an answer: the venue of a concert, the artists of a festival.
    select k.user_id
    from public.containment_closure cc
    join public.log_links k on k.entity_id = cc.descendant_id
      or k.entity_id in (select merged_id from public.entity_merges m where m.surviving_id = cc.descendant_id)
    where cc.ancestor_id = any(p_entities)
    union
    select user_id from public.user_list_progress$b$);

select pg_temp.patch('refresh_list', $a$(select o.user_id, o.mode, coalesce(mg.surviving_id, o.entity_id) as entity_id
        from public.logs o left join public.entity_merges mg on mg.merged_id = o.entity_id and mg.unmerged_at is null
        where o.status = 'logged')$a$, $b$(select o.user_id, o.mode, o.entity_id from public.log_reach o where o.status = 'logged')$b$);

select pg_temp.patch('my_list_stats', $a$(select o.user_id, coalesce(mg.surviving_id, o.entity_id) as entity_id from open join public.logs o on o.user_id = open.user_id
          left join public.entity_merges mg on mg.merged_id = o.entity_id and mg.unmerged_at is null
          where$a$, $b$(select o.user_id, o.entity_id from open join public.log_reach o on o.user_id = open.user_id
          where$b$);

select pg_temp.patch('ticked_things', $a$  from public.logs l
  left join public.entity_merges m on m.merged_id = l.entity_id and m.unmerged_at is null
  join public.entities e on e.id = coalesce(m.surviving_id, l.entity_id)$a$, $b$  from public.log_reach l
  join public.entities e on e.id = l.entity_id$b$);

select pg_temp.patch('profile_page', $a$    from mine join public.containment_closure cc on cc.descendant_id = mine.entity_id$a$, $b$    from (select entity_id from mine
      union
      select k.entity_id from who join public.log_reach k on k.user_id = who.id and k.linked and k.status = 'logged' and k.visibility <> 'private'
      join public.entities e on e.id = k.entity_id and e.status <> 'draft') x
    join public.containment_closure cc on cc.descendant_id = x.entity_id$b$);

select pg_temp.patch('facts_of', $a$    from (select distinct entity_id from own) o join public.containment_closure cc$a$, $b$    from (select entity_id from own
      union
      select k.entity_id from public.log_reach k join public.entities e on e.id = k.entity_id and (not p_others or nullif(e.status, 'draft') is not null)
      where k.user_id = p_user and k.linked and k.status = 'logged' and (not p_others or nullif(k.visibility, 'private') is not null)) o
    join public.containment_closure cc$b$);

select pg_temp.patch('my_follow_choices', $a$    from public.logs l
    join (select$a$, $b$    from public.log_reach l
    join (select$b$);

select pg_temp.patch('drop_unused', $a$      and not exists (select 1 from public.list_members m where m.entity_id = e.id)$a$, $b$      and not exists (select 1 from public.log_links k where k.entity_id = e.id)
      and not exists (select 1 from public.list_members m where m.entity_id = e.id)$b$);

-- ── Why something is ticked ──────────────────────────────────────────────────────────────────
select pg_temp.patch('my_through', $a$    where m.entity_id <> p_entity_id
    group by 1, 2, 3$a$, $b$    where m.entity_id <> p_entity_id
    group by 1, 2, 3
    union all
    -- An answer of a log: the concert in this stadium. What is inside it already, isn't named twice.
    select k.thing_id, max(k.last_at), max(k.last_on), min(cc.depth)
    from public.my_linked() k
    join public.containment_closure cc on cc.descendant_id = k.entity_id and cc.ancestor_id = p_entity_id
    where k.thing_id <> p_entity_id
      and not exists (select 1 from public.containment_closure o where o.descendant_id = k.thing_id and o.ancestor_id = p_entity_id)
    group by 1$b$);

select pg_temp.patch('my_list_things', $a$cc.ancestor_id = any(p_ids)
    group by 1, 2$a$, $b$cc.ancestor_id = any(p_ids)
    group by 1, 2
    union all
    select cc.ancestor_id, k.thing_id, max(k.last_at), max(k.last_on), min(cc.depth)
    from public.my_linked() k
    join public.containment_closure cc on cc.descendant_id = k.entity_id and cc.ancestor_id = any(p_ids)
    where not exists (select 1 from public.containment_closure o where o.descendant_id = k.thing_id and o.ancestor_id = cc.ancestor_id)
    group by 1, 2$b$);

select pg_temp.patch('my_list_page', $a$    from mine m
    -- From your logs up, not from a country down to everything in it.
    cross join lateral (select x.ancestor_id, x.descendant_id, x.depth from public.containment_closure x where x.descendant_id = m.entity_id offset 0) cc
    join page p on p.entity_id = cc.ancestor_id and cc.descendant_id <> p.entity_id
    join public.entities i on i.id = m.entity_id
    join public.entity_types it on it.id = i.entity_type_id
    where m.logged and p.done and not p.logged$a$, $b$    from (select entity_id, entity_id as thing_id, last_on, last_at from mine where logged
          union all select k.entity_id, k.thing_id, k.last_on, k.last_at from public.my_linked() k) m
    -- From your logs up, not from a country down to everything in it.
    cross join lateral (select x.ancestor_id, x.descendant_id, x.depth from public.containment_closure x where x.descendant_id = m.entity_id offset 0) cc
    join page p on p.entity_id = cc.ancestor_id
    join public.entities i on i.id = m.thing_id
    join public.entity_types it on it.id = i.entity_type_id
    where p.done and not p.logged$b$);

-- ── The page of a list: each concert below its artist ────────────────────────────────────────
-- Your logs of one thing, when they say where or who, or when it is an artist. Your own only.
create function public.my_moments(p_entity bigint, p_type text) returns jsonb
language sql stable set search_path = '' as $$
  select case when p_type = 'artist' or bool_or(l.fields ?| array['venue', 'acts']) then
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.id::text, 'on', case when l.occurred_precision <> 'unknown' then l.occurred_on end, 'prec', l.occurred_precision,
      'venue', public.answer_text(l.fields -> 'venue'), 'at', l.fields #>> '{venue,id}',
      'acts', case when jsonb_typeof(l.fields -> 'acts') = 'array' then (select jsonb_agg(a ->> 'name') from jsonb_array_elements(l.fields -> 'acts') a) end))
      order by case when l.occurred_precision <> 'unknown' then l.occurred_on end desc nulls last, l.created_at desc, l.id desc) end
  from public.logs l
  where l.user_id = (select auth.uid()) and l.status = 'logged'
    and (l.entity_id = p_entity or l.entity_id in (select m.merged_id from public.entity_merges m where m.surviving_id = p_entity and m.unmerged_at is null))
$$;
revoke all on function public.my_moments(bigint, text) from public;
grant execute on function public.my_moments(bigint, text) to anon, authenticated;
revoke all on function public.answer_text(jsonb) from public;
grant execute on function public.answer_text(jsonb) to anon, authenticated;

select pg_temp.patch('my_list_page', $a$        'closed', closed, 'reopens', reopens,$a$, $b$        'moments', case when logged then public.my_moments(entity_id, type_key) end,
        'closed', closed, 'reopens', reopens,$b$);
select pg_temp.patch('my_list_page', $a$    'matched', (select count(*) from hit),$a$, $b$    -- Your logs of the things on it: how many concerts, on a list of artists.
    'visits', (select count(*) from public.log_reach g where g.user_id = (select auth.uid()) and g.status = 'logged' and not g.linked
      and exists (select 1 from public.list_members m where m.list_id = p_list_id and m.entity_id = g.entity_id and not m.excluded offset 0)
      and (p_part is null or exists (select 1 from public.list_member_places pc where pc.list_id = p_list_id and pc.place_id = p_part and pc.entity_id = g.entity_id offset 0))),
    'matched', (select count(*) from hit),$b$);

-- An artist has no place of its own: the diary then says where you saw them.
select pg_temp.patch('my_logs_page', $a$           case when l.occurred_precision <> 'unknown' then l.occurred_on end as day
    from public.logs l$a$, $b$           case when l.occurred_precision <> 'unknown' then l.occurred_on end as day, public.answer_text(l.fields -> 'venue') as venue
    from public.logs l$b$,
  $a$(select c.canonical_name from public.entity_locations el join public.entities c on c.id = el.place_id where el.entity_id = page.entity_id))$a$,
  $b$(select c.canonical_name from public.entity_locations el join public.entities c on c.id = el.place_id where el.entity_id = page.entity_id), page.venue)$b$,
  $a$coalesce(b.city_attr, '')), qs.q) > 0)$a$, $b$coalesce(b.city_attr, '') || ' ' || coalesce(b.venue, '')), qs.q) > 0)$b$);

-- ── Making a list with what you saw ──────────────────────────────────────────────────────────
select pg_temp.patch('write_list_details', $a$x not in ('rating', 'companions', 'note'))$a$, $b$x not in ('venue', 'rating', 'companions', 'note'))$b$,
  $a$field_key in ('rating', 'companions', 'note')$a$, $b$field_key in ('venue', 'rating', 'companions', 'note')$b$,
  $a$case when k = 'rating' then$a$, $b$case when k in ('venue', 'rating') then$b$,
  $a$unnest(array['rating',$a$, $b$unnest(array['venue', 'rating',$b$);
select pg_temp.patch('list_own_details', $a$field_key in ('rating',$a$, $b$field_key in ('venue', 'rating',$b$);

-- What somebody filled in stands below each name while changing the list.
select pg_temp.patch('my_own_list', $a$'note', note,$a$, $b$'note', note, 'moments', public.my_moments(id, type_key),$b$);

-- It also says which thing each item became, in the order they came in.
do $$
declare v text := pg_get_functiondef('public.put_on_own_list'::regproc); w text;
begin
  w := replace(v, 'OUT made bigint[])', 'OUT made bigint[], OUT ids bigint[])');
  w := replace(w, E'  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth) select i, i,', E'  ids := v_ids;\n  insert into public.containment_closure (ancestor_id, descendant_id, kind, depth) select i, i,');
  -- On a list of concerts the place or festival somebody picked stays one.
  w := replace(w, $a$public.list_category(l.id) = 'other')$a$, $b$public.list_category(l.id) in ('other', 'artist'))$b$);
  if strpos(w, 'OUT ids') = 0 or strpos(w, 'ids := v_ids') = 0 or strpos(w, '''artist''') = 0 then raise exception 'put_on_own_list() looks different'; end if;
  drop function public.put_on_own_list(public.lists, jsonb);
  execute w;
end $$;
revoke all on function public.put_on_own_list(public.lists, jsonb) from public, anon, authenticated;

-- "logs" on an item: what somebody filled in below its name while making the list, each as my_save_log() takes it.
select pg_temp.patch('my_new_list', 'v_added bigint[]; v_first bigint;', 'v_put record; v_first bigint; g record; v_ans jsonb;',
  'v_added := (public.put_on_own_list(l, p_items)).added;', $b$if (select count(*) from jsonb_array_elements(p_items) i, jsonb_array_elements(case when jsonb_typeof(i -> 'logs') = 'array' then i -> 'logs' else '[]' end)) > 200 then
    raise exception 'That is a lot at once. Make the list first, then add the rest'; end if;
  v_put := public.put_on_own_list(l, p_items);$b$,
  $a$  perform public.my_save_list(l.id, coalesce(p_fields$a$, $b$  for g in select v_put.ids[i.nr] as thing, j.log from jsonb_array_elements(p_items) with ordinality i(item, nr),
      jsonb_array_elements(case when jsonb_typeof(i.item -> 'logs') = 'array' then i.item -> 'logs' else '[]' end) with ordinality j(log, o) order by i.nr, j.o loop
    v_ans := public.my_save_log(g.log - 'log' || jsonb_build_object('entity', g.thing, 'another', true));
    if v_ans ? 'error' then raise exception 'One of these could not be saved'; end if;
  end loop;
  if v_ans is not null then perform public.recompute_user_progress(v_me); end if;
  perform public.my_save_list(l.id, coalesce(p_fields$b$);

-- ── Finding a venue ──────────────────────────────────────────────────────────────────────────
-- Our own places first, also by an old name ("was"), then theatres we only know by name. Names people typed elsewhere
-- are never in here.
create function public.search_venues(p_q text) returns jsonb
language sql stable set search_path = '' as $$
  with q as materialized (select public.f_unaccent(trim(regexp_replace(left(p_q, 80), '\s+', ' ', 'g'))) as s),
  w as materialized (select s, string_to_array(s, ' ') as words from q where length(s) >= 2),
  found as (
    select e.id, e.canonical_name as name, e.name_key, t.key as type, e.attributes, e.created_by
    from w, public.entities e join public.entity_types t on t.id = e.entity_type_id
    where (e.id = any (array(select public.search_candidates(p_q))) or e.created_by = (select auth.uid()) and e.status in ('draft', 'unchecked'))
      and t.primitive = 'place' and t.key not in ('continent', 'country', 'territory', 'state', 'whs_component')
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id and m.unmerged_at is null)
  ),
  named as (
    select f.*, case when exists (select 1 from unnest(w.words) x where strpos(f.name_key, x) = 0) then (
      select min(a.alias) from public.entity_aliases a where a.entity_id = f.id and not exists (select 1 from unnest(w.words) x where strpos(public.f_unaccent(a.alias), x) = 0)) else '' end as was, w.s
    from found f, w
  ),
  things as (
    select n.*, row_number() over (order by starts_with(n.name_key, n.s) desc, n.was = '' desc, (n.type = 'city'), length(n.name), n.name, n.id) as r
    from named n where n.was is not null order by r limit 8
  ),
  placed as (
    select t.*, coalesce((select c.canonical_name from public.containment_closure cc join public.entities c on c.id = cc.ancestor_id
        join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'city'
        where cc.descendant_id = t.id and cc.kind = 'geographic' and cc.depth > 0 order by cc.depth, c.id limit 1), nullif(t.attributes ->> 'city', '')) as city
    from things t
  ),
  names as (
    select c.name, c.city, c.wikidata, row_number() over (order by starts_with(c.plain_name, w.s) desc, c.weight desc, c.name, c.city) as r
    from (select distinct on (x.plain_name, x.plain_city) x.* from public.log_choices x where x.field_key = 'venue' order by x.plain_name, x.plain_city, x.weight desc) c, w
    where not exists (select 1 from unnest(w.words) x where strpos(c.plain_name || ' ' || c.plain_city, x) = 0)
      and not exists (select 1 from placed p where p.name_key = c.plain_name)
    order by r limit 6
  )
  select coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id::text, 'name', p.name, 'type', p.type, 'city', p.city, 'was', nullif(p.was, ''),
      'closed', p.attributes ->> 'closed', 'reopens', p.attributes ->> 'reopens')) order by p.r) from placed p), '[]')
    || coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', n.name, 'city', n.city, 'wikidata', n.wikidata)) order by n.r) from names n), '[]')
$$;
revoke all on function public.search_venues(text) from public;
grant execute on function public.search_venues(text) to authenticated;

-- ── What the back-end sees ───────────────────────────────────────────────────────────────────
-- A venue typed for an artist can be somebody's home. It only comes up when several people typed the same one.
create or replace function public.admin_answers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (
    with typed as (
      select l.entity_id, d.key as field, d.key = 'venue' and t.key <> 'musical' as loose, public.answer_text(l.fields -> d.key) as answer, l.user_id, l.updated_at
      from public.logs l join public.log_field_defs d on d.own_answer and l.fields ? d.key
      join public.entities e on e.id = l.entity_id and e.status in ('active', 'unchecked') join public.entity_types t on t.id = e.entity_type_id
      where l.fields ?| array['venue', 'series', 'stand', 'version', 'generation'] and l.visibility <> 'private'
        and not (jsonb_typeof(l.fields -> d.key) = 'object' and l.fields -> d.key ? 'id')
    ), per as (
      select min(entity_id) as entity_id, field, loose, public.f_unaccent(answer) as key, mode() within group (order by answer) as answer, count(distinct user_id) as people, min(updated_at) as at
      from typed where length(answer) between 1 and 120 group by field, loose, 4, case when not loose then entity_id end
      having not loose or count(distinct user_id) > 1
    )
    select coalesce(jsonb_agg(x.j order by x.at), '[]') from (
      select p.at, jsonb_build_object('entity', e.id::text, 'name', e.canonical_name, 'type', t.key, 'field', p.field, 'label', coalesce(f.label_override, d.label),
        'key', p.key, 'answer', p.answer, 'people', p.people, 'at', p.at, 'shared', d.shared_choices) as j
      from per p join public.entities e on e.id = p.entity_id
      join public.entity_types t on t.id = e.entity_type_id join public.log_field_defs d on d.key = p.field
      left join public.entity_type_log_fields f on f.entity_type_id = t.id and f.field_key = p.field
      where not exists (select 1 from public.log_answers_settled s where (s.entity_id = p.entity_id or p.loose) and s.field_key = p.field and s.answer = p.key)
        and not public.log_answer_known(p.entity_id, p.field, p.answer)
        and not (p.loose and exists (select 1 from public.log_choices c where c.field_key = 'venue' and c.plain_name = p.key))
      order by p.at limit 100) x);
end $$;
