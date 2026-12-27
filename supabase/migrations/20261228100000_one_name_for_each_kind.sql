-- What Alex said yes to in the document about how content is structured (26 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. The long lists of venues open on what somebody logged, like Airports and Museums. They may be live already, or still wait.
update public.list_drafts set about = about || '{"yours_first": true}' where key in ('theatres', 'concert_venues', 'football_venues') and kind = 'new';
update public.lists set yours_first = true
  where not yours_first and id in (select d.list_id from public.list_drafts d where d.key in ('theatres', 'concert_venues', 'football_venues'));

-- 2. A tennis tournament is an event, and Tennis is only the category, as with Venue and Football.
do $do$
declare v_tennis int := (select id from public.entity_types where key = 'tennis_tournament'); v_event int := (select id from public.entity_types where key = 'event'); v_list bigint;
begin
  -- The category came with the list, put live from the back-end, so a database without it has nothing to do.
  if v_tennis is null or v_event is null then return; end if;
  -- The parts by level keep their numbers, so whoever follows one still does.
  insert into public.category_facts (entity_type_id, key, own_name) values (v_event, 'level', 'Tennis {}') on conflict do nothing;
  update public.category_types set entity_type_id = v_event where entity_type_id = v_tennis;
  delete from public.category_facts where entity_type_id = v_tennis;
  update public.lists l set category_id = v_tennis from public.catalogues c
    where c.id = l.catalogue_id and c.entity_type_id = v_tennis and l.category_id is null;
  update public.catalogues set entity_type_id = v_event where entity_type_id = v_tennis;
  update public.entities set entity_type_id = v_event where entity_type_id = v_tennis;
  delete from public.list_types where entity_type_id = v_tennis;
  delete from public.entity_type_log_fields where entity_type_id = v_tennis;
  update public.entity_types set name = 'Tennis', plural = 'things', used_for = 'lists' where id = v_tennis;
  -- A next version of the list comes in as events.
  update public.list_drafts set about = about || '{"category": {"key": "event"}, "under": "tennis_tournament"}' where about -> 'category' ->> 'key' = 'tennis_tournament';
  for v_list in select id from public.lists where category_id = v_tennis loop perform public.refresh_list(v_list); end loop;
end $do$;
-- Two of them were on The Modern Season as well. What is one thing is decided under To review, Doubles.
select public.note_double(a.source, a.natural_key, b.source, b.natural_key)
from (values ('event/wimbledon', 'tennis/wimbledon'), ('event/queens-club-championships', 'tennis/queen-s-club-championships')) v(a, b)
join public.entities a on a.source = 'curated' and a.natural_key = v.a and a.status <> 'merged'
join public.entities b on b.source = 'curated' and b.natural_key = v.b and b.status <> 'merged';

-- A list where hardly anything has the fact gets no pills for it: The Modern Season has fifty events and two of tennis.
select pg_temp.put_in('public.list_facts(bigint, bigint)', 'from t join here h on h.id = t.id group by t.key, t.position) x)',
  $n$from t join here h on h.id = t.id group by t.key, t.position
            having p_part is not null or sum(t.members) >= 10 or sum(t.members) * 2 >= (select z.members from public.list_sizes z where z.list_id = p_list)) x)$n$);

-- And how a part is called as a list, also when it is too small to follow: "Tennis Grand Slam".
select pg_temp.put_in('public.list_facts(bigint, bigint)', '''own'', (select c.own from can c where c.part_id = t.id))',
  '''own'', (select c.own from can c where c.part_id = t.id), ''called'', (select n.own from public.part_names n where n.id = t.id))');

-- 5. World Heritage has parts by what it is: cultural, natural or both.
-- 102 sites came without it: by the criteria of UNESCO (i to vi cultural, vii to x natural).
update public.entities e set attributes = e.attributes || jsonb_build_object('category', x.what)
  from (values ('Natural', '{33,262,354,577,629,686,839,892,1000,1035,1060,1102,1237,1314,1380,1434,1461,1728}'::text[]), ('Mixed', '{417,1147,1308,1356,1415,1534}'),
    ('Cultural', '{13,116,119,132,148,166,173,198,208,211,228,231,239,244,247,263,277,278,292,306,311,314,320,322,353,422,476,492,502,540,549,560,598,616,678,707,710,739,753,761,772,840,859,931,959,1018,1024,1058,1078,1100,1107,1121,1183,1189,1217,1220,1225,1231,1236,1269,1272,1277,1278,1295,1321,1333,1364,1423,1470,1496,1504,1552,1561,1567,1571,1608,1671,1715}')) x(what, keys)
  where e.entity_type_id = (select id from public.entity_types where key = 'whs') and e.source = 'unesco' and e.natural_key = any(x.keys) and not e.attributes ? 'category';
insert into public.category_facts (entity_type_id, key, own_name) select id, 'category', '{} World Heritage' from public.entity_types where key = 'whs' on conflict do nothing;
select public.refresh_list(l.id) from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
  where t.key = 'whs' and l.derived_from_entity_id is null and l.owner_id is null;

-- 4. A chain restaurant says which chain, so a next chain is a new list and not a new kind.
-- The triggers on this table keep the plan they made for the few rows above, which would take minutes for these 41,000.
discard plans;
update public.entities e set attributes = e.attributes || '{"brand": "McDonald''s"}' from public.entity_types t
  where t.id = e.entity_type_id and t.key = 'mcdonalds' and not e.attributes ? 'brand' and e.source = 'overture';

-- 8. A state, a territory and a part of a World Heritage Site are never a category.
update public.entity_types set used_for = 'things' where key in ('state', 'territory', 'whs_component');
update public.lists set name = 'Endurance races' where slug = 'endurance-races' and name = 'Endurance Races' and owner_id is null;
update public.lists set name = 'Great rail journeys' where slug = 'great-rail-journeys' and name = 'Great Rail Journeys' and owner_id is null;

-- Six old towns on the World Heritage list lie in the city of the same name, so a visit there ticks the city too.
create temp table towns on commit drop as
select s.id as site, c.id as city from (values ('1605', 'Q66485'), ('689', 'Q867586'), ('929', 'Q54898'), ('731', 'Q1779992'), ('873', 'Q28827968'), ('502', 'Q235004')) v(ref, qid)
  join public.entities s on s.source = 'unesco' and s.natural_key = v.ref
  join public.entities c on c.source = 'wikidata' and c.natural_key = v.qid and c.id <> s.id;
insert into public.containment_edges (child_id, parent_id, kind) select site, city, 'geographic' from towns on conflict do nothing;
select public.refresh_entities(array(select site from towns)) where exists (select 1 from towns);
-- Under overrides, as after an edit in the back-end, so that a load leaves it alone.
update public.entities set canonical_name = 'Visby', slug = 'visby', overrides = overrides || jsonb_build_object('name', canonical_name)
  where source = 'wikidata' and natural_key = 'Q1779992' and canonical_name = 'Hanseatic town of Visby';
-- These ski resorts had the Wikidata number of the town, and a later load would take the two for one.
update public.entities e set attributes = e.attributes - 'wikidata', overrides = e.overrides || jsonb_build_object('a.wikidata', e.attributes -> 'wikidata')
  from public.entity_types t where t.id = e.entity_type_id and t.key = 'ski_resort' and e.attributes ->> 'wikidata' in (
    select c.natural_key from public.entities c join public.entity_types y on y.id = c.entity_type_id and y.key = 'city' where c.source = 'wikidata');
