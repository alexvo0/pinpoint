-- Food chains (Alex, 31 Dec 2026: "maybe list of all different US fast food brands? Same for some other countries"): one catalogue where
-- people tick a chain once, whatever branch it was, with its country and what it serves as parts to follow ("American chains",
-- "Coffee chains"). The chains wait in the back-end. The country is a word and no link, or a burger would tick the United States.
-- This works in either order: before they go live the kind is made here, after that only the parts are added.
set local lock_timeout = '8s';

insert into public.entity_types (key, name, plural, primitive, repeatable, shown_under_id, icon, hue, counted, words, status_labels)
  select 'food_chain', 'Food chain', 'food chains', 'product', true, id, 'Hamburger', 'burger', 'tried', 'fast food, food chains, restaurant chains, chain restaurants, junk food, takeaway', '{"logged":"Tried","wishlisted":"Want to try"}'
  from public.entity_types where key = 'restaurant' on conflict (key) do nothing;
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position)
  select t.id, f.key, case when f.n < 3 then 'first' else 'button' end, f.n from public.entity_types t, unnest(array['rating', 'date', 'photos', 'companions', 'note', 'visibility']) with ordinality f(key, n)
  where t.key = 'food_chain' and not exists (select 1 from public.entity_type_log_fields x where x.entity_type_id = t.id) on conflict do nothing;
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t, public.themes h where t.key = 'food_chain' and h.key = 'food' on conflict do nothing;

-- Named one by one, so they can be followed though the catalogue is long (can_track_type()): countries with ten chains or more, and every sort of food.
insert into public.category_facts (entity_type_id, key, own_name, many, follow_only, position)
  select t.id, v.key, '{} chains', v.many, v.follow_only, v.position from public.entity_types t cross join (values
    ('from', false, array['united states', 'united kingdom', 'japan', 'france', 'canada', 'germany', 'taiwan', 'china', 'south africa', 'netherlands', 'spain', 'australia', 'russia', 'philippines', 'italy', 'south korea', 'india', 'belgium', 'brazil', 'hong kong', 'israel', 'indonesia', 'turkey', 'sweden', 'mexico', 'poland', 'thailand', 'colombia', 'austria', 'malaysia', 'finland', 'ireland', 'greece', 'singapore', 'ukraine'], 1::smallint),
    ('serves', true, array['burgers', 'chicken', 'pizza', 'sandwiches', 'tacos and burritos', 'kebab', 'hot dogs and fries', 'asian', 'pasta', 'fish', 'steak and grill', 'salads and juice', 'diners', 'pubs', 'coffee', 'bubble tea', 'bakery', 'ice cream'], 2::smallint)) v(key, many, follow_only, position)
  where t.key = 'food_chain' on conflict do nothing;
insert into public.category_types (entity_type_id, key, value, name, own_name)
  select t.id, 'from', lower(v.name), v.name, v.own_name from public.entity_types t cross join (values
    ('Argentina', 'Argentine chains'), ('Armenia', 'Armenian chains'), ('Australia', 'Australian chains'), ('Austria', 'Austrian chains'), ('Azerbaijan', 'Azerbaijani chains'), ('Bangladesh', 'Bangladeshi chains'),
    ('Barbados', 'Barbadian chains'), ('Belarus', 'Belarusian chains'), ('Belgium', 'Belgian chains'), ('Brazil', 'Brazilian chains'), ('Bulgaria', 'Bulgarian chains'), ('Canada', 'Canadian chains'),
    ('Chile', 'Chilean chains'), ('China', 'Chinese chains'), ('Colombia', 'Colombian chains'), ('Costa Rica', 'Costa Rican chains'), ('Cuba', 'Cuban chains'), ('Czechia', 'Czech chains'),
    ('Denmark', 'Danish chains'), ('Egypt', 'Egyptian chains'), ('Finland', 'Finnish chains'), ('France', 'French chains'), ('Georgia', 'Georgian chains'), ('Germany', 'German chains'),
    ('Ghana', 'Ghanaian chains'), ('Greece', 'Greek chains'), ('Guatemala', 'Guatemalan chains'), ('Hong Kong', 'Hong Kong chains'), ('Hungary', 'Hungarian chains'), ('Iceland', 'Icelandic chains'),
    ('India', 'Indian chains'), ('Indonesia', 'Indonesian chains'), ('Ireland', 'Irish chains'), ('Israel', 'Israeli chains'), ('Italy', 'Italian chains'), ('Japan', 'Japanese chains'),
    ('Lebanon', 'Lebanese chains'), ('Lithuania', 'Lithuanian chains'), ('Macau', 'Macanese chains'), ('Malaysia', 'Malaysian chains'), ('Mexico', 'Mexican chains'), ('Moldova', 'Moldovan chains'),
    ('Netherlands', 'Dutch chains'), ('New Zealand', 'New Zealand chains'), ('Nigeria', 'Nigerian chains'), ('North Korea', 'North Korean chains'), ('Norway', 'Norwegian chains'), ('Peru', 'Peruvian chains'),
    ('Philippines', 'Philippine chains'), ('Poland', 'Polish chains'), ('Portugal', 'Portuguese chains'), ('Romania', 'Romanian chains'), ('Russia', 'Russian chains'), ('Rwanda', 'Rwandan chains'),
    ('Saudi Arabia', 'Saudi chains'), ('Serbia', 'Serbian chains'), ('Singapore', 'Singaporean chains'), ('Slovakia', 'Slovak chains'), ('South Africa', 'South African chains'), ('South Korea', 'South Korean chains'),
    ('Spain', 'Spanish chains'), ('Sweden', 'Swedish chains'), ('Switzerland', 'Swiss chains'), ('Taiwan', 'Taiwanese chains'), ('Thailand', 'Thai chains'), ('Tunisia', 'Tunisian chains'),
    ('Turkey', 'Turkish chains'), ('Ukraine', 'Ukrainian chains'), ('United Arab Emirates', 'Emirati chains'), ('United Kingdom', 'British chains'), ('United States', 'American chains'), ('Venezuela', 'Venezuelan chains'),
    ('Vietnam', 'Vietnamese chains')) v(name, own_name)
  where t.key = 'food_chain' on conflict (entity_type_id, key, value) do update set own_name = excluded.own_name;
insert into public.category_types (entity_type_id, key, value, name, own_name)
  select t.id, 'serves', lower(v.name), v.name, v.own_name from public.entity_types t cross join (values
    ('Burgers', 'Burger chains'), ('Chicken', 'Chicken chains'), ('Pizza', 'Pizza chains'), ('Sandwiches', 'Sandwich chains'), ('Tacos and burritos', 'Taco and burrito chains'), ('Kebab', 'Kebab chains'), ('Hot dogs and fries', 'Hot dog and fries chains'), ('Asian', 'Asian food chains'), ('Pasta', 'Pasta chains'), ('Fish', 'Fish chains'), ('Steak and grill', 'Steak and grill chains'), ('Salads and juice', 'Salad and juice chains'), ('Diners', 'Diner chains'), ('Pubs', 'Pub chains'), ('Coffee', 'Coffee chains'), ('Bubble tea', 'Bubble tea chains'), ('Bakery', 'Bakery chains'), ('Ice cream', 'Ice cream chains')) v(name, own_name)
  where t.key = 'food_chain' on conflict (entity_type_id, key, value) do update set own_name = excluded.own_name;

-- Picked, never typed. The form for a missing chain asks both; the countries it offers are those in use.
insert into public.detail_answers (entity_type_id, key, kind, answers, asked)
  select t.id, v.key, 'pick', v.answers, v.asked from public.entity_types t cross join (values
    ('from', null::text[], 1::smallint),
    ('serves', array['Burgers', 'Chicken', 'Pizza', 'Sandwiches', 'Tacos and burritos', 'Kebab', 'Hot dogs and fries', 'Asian', 'Pasta', 'Fish', 'Steak and grill', 'Salads and juice', 'Diners', 'Pubs', 'Coffee', 'Bubble tea', 'Bakery', 'Ice cream'], 2::smallint)) v(key, answers, asked)
  where t.key = 'food_chain' on conflict do nothing;

-- Those that went live before this are in no part yet.
select public.refresh_types(array(select e.id from public.entities e where e.entity_type_id = (select id from public.entity_types where key = 'food_chain')));
