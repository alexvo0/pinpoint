-- The catalogue Restaurants has a filter for the stars of the Michelin Guide (Alex, 31 Dec 2026: "with filter for number of
-- stars"). The restaurants themselves wait in the back-end. Only the guide's own stars: those of others are lists of their own.
set local lock_timeout = '8s';

-- A filter only, so nothing can be followed: restaurants with three stars are a list by itself already.
insert into public.category_facts (entity_type_id, key, own_name, follow_only, position)
  select id, 'michelin', '{} restaurants', '{}', 1 from public.entity_types where key = 'restaurant' on conflict do nothing;
insert into public.category_types (entity_type_id, key, value, name, own_name)
  select t.id, 'michelin', lower(v.name), v.name, v.own_name from public.entity_types t
  cross join (values ('3 stars', 'Restaurants with three stars'), ('2 stars', 'Restaurants with two stars'), ('1 star', 'Restaurants with one star'),
    ('Bib Gourmand', 'Bib Gourmand restaurants'), ('Had a star', 'Restaurants that had a star')) v(name, own_name)
  where t.key = 'restaurant' on conflict do nothing;

-- Those we have already: going live only fills in what is new. Three stars are those on that list.
update public.entities e set attributes = e.attributes || '{"michelin": "3 stars"}'
where e.status <> 'merged' and not e.attributes ? 'michelin' and e.id in (
  select m.entity_id from public.list_members m join public.lists l on l.id = m.list_id where l.slug = 'michelin-three-star-restaurants' and not m.excluded);
update public.entities e set attributes = e.attributes || jsonb_build_object('michelin', s.stars)
from (values
  ('wikidata', 'Q66382933', '2 stars'),
  ('wikidata', 'Q125847338', '2 stars'),
  ('curated', 'restaurant/enigma-barcelona', '2 stars'),
  ('wikidata', 'Q4803285', '1 star'),
  ('curated', 'restaurant/elkano-getaria', '1 star'),
  ('curated', 'restaurant/al-gatto-verde-modena', '2 stars'),
  ('wikidata', 'Q85092826', '2 stars'),
  ('wikidata', 'Q89921326', '2 stars'),
  ('wikidata', 'Q124130266', '2 stars'),
  ('wikidata', 'Q121461419', '2 stars'),
  ('curated', 'restaurant/nusara-bangkok', '1 star'),
  ('curated', 'restaurant/meet-the-bund-shanghai', '1 star'),
  ('curated', 'restaurant/potong-bangkok', '1 star'),
  ('curated', 'restaurant/ru-yuan-hangzhou', '2 stars'),
  ('wikidata', 'Q130251358', '1 star')) s(source, natural_key, stars)
where e.source = s.source and e.natural_key = s.natural_key and e.entity_type_id = (select id from public.entity_types where key = 'restaurant') and not e.attributes ? 'michelin';

-- Picked in "Suggest an edit" and in the back-end, never typed, as every detail with set answers. The form for a missing restaurant doesn't ask it.
insert into public.detail_answers (entity_type_id, key, kind, answers)
  select id, 'michelin', 'pick', array['3 stars', '2 stars', '1 star', 'Bib Gourmand', 'Had a star'] from public.entity_types where key = 'restaurant' on conflict do nothing;

-- Restaurants went live before this filter was there (31 Dec 2026), so its things are in no part yet.
select public.refresh_types(array(select e.id from public.entities e where e.entity_type_id = (select id from public.entity_types where key = 'restaurant') and e.attributes ? 'michelin'
  and not exists (select 1 from public.list_member_places p join public.category_types t on t.id = p.place_id and t.key = 'michelin' where p.entity_id = e.id)));
