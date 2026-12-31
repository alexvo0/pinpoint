-- The catalogues Night clubs and Festivals (Alex, 31 Dec 2026): what music a club plays and what sort of festival it is become
-- filters and parts ("Techno clubs", "Jazz festivals"). Before the two lists go live. Light: 170 things we have already hear what they are.
set local lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- A new category for a list whose kind we have already ("Clubbing" for venues) was refused on going live with "Pick a category": the planner
-- asks heading_id() while it plans, and doesn't see the category made just before. So look it up first.
select pg_temp.put_in('public.admin_draft_start(bigint, boolean)', 'v_under text;', 'v_under text; v_head int;');
select pg_temp.put_in('public.admin_draft_start(bigint, boolean)', 'insert into public.lists (catalogue_id,', 'v_head := public.heading_id(v_under);
    insert into public.lists (catalogue_id,');
select pg_temp.put_in('public.admin_draft_start(bigint, boolean)', 'on g.id = public.heading_id(v_under)', 'on g.id = v_head');

-- A club is a venue, and what people are into is Clubbing. Not when somebody made it already, by putting the list live first.
insert into public.entity_types (key, name, heading, plural, primitive, repeatable, status_labels, icon, hue, used_for, words, counted)
  select 'clubbing', 'Clubbing', 'Clubbing', 'things', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'MusicNotes', 'music', 'lists', 'night clubs, clubs, clubbing, disco, nightlife', 'visited'
  where public.heading_called('Clubbing') is null;
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t, public.themes h where t.key = public.heading_called('Clubbing') and h.key = 'music' on conflict do nothing;

-- A fact of a kind that only says something on lists of one category: the music of a club, not of every concert hall.
alter table public.category_facts add column category text;
comment on column public.category_facts.category is 'Key of a category: only on its lists. Empty: on every list of the kind. No foreign key, or PostgREST sees two ways from a category to its facts and refuses both.';
select pg_temp.put_in('public.list_facts_of()', 'join public.lists l on l.catalogue_id = c.id', 'join public.lists l on l.catalogue_id = c.id and (f.category is null or l.category_id = (select g.id from public.entity_types g where g.key = f.category))');

insert into public.category_facts (entity_type_id, key, own_name, many, category)
  select id, 'music', '{} clubs', true, public.heading_called('Clubbing') from public.entity_types where key = 'stadium' on conflict do nothing;
insert into public.category_facts (entity_type_id, key, own_name, many, position)
  select t.id, v.key, '{} festivals', v.many, v.position from public.entity_types t cross join (values ('festival_type', false, 1), ('music', true, 2)) v(key, many, position) where t.key = 'festival' on conflict do nothing;

-- What can be picked for one that somebody adds.
insert into public.detail_answers (entity_type_id, key, kind, answers, asked)
  select t.id, v.key, 'pick', v.answers, v.asked from (values
    (public.heading_called('Clubbing'), 'music', array['Afrobeats', 'Blues', 'Classical', 'Country', 'Dance and electronic', 'Disco', 'Drum and bass', 'Folk', 'Goth', 'Hardcore', 'Hip-hop', 'House', 'Indie',
      'J-pop', 'Jazz', 'K-pop', 'Latin', 'Metal', 'New wave', 'Pop', 'Punk', 'Reggae', 'Rock', 'Schlager', 'Soul and R&B', 'Techno', 'Trance'], 1),
    ('festival', 'festival_type', array['Arts and theatre', 'Carnival', 'Film', 'Food and drink', 'Light and flower', 'Music', 'Pride', 'Traditional'], 0)) v(type, key, answers, asked)
  join public.entity_types t on t.key = v.type on conflict do nothing;
update public.detail_answers d set answers = array(select distinct x from unnest(d.answers || array['Blues', 'Goth', 'Punk', 'Reggae']) x order by x)
  from public.entity_types t where t.id = d.entity_type_id and t.key = 'festival' and d.key = 'music';

-- The hundred festivals that are live say their music in a sentence ("Indie, electronic"). Each answer apart, in the words above.
update public.entities e set attributes = e.attributes || jsonb_build_object('festival_type', 'Music') || jsonb_strip_nulls(jsonb_build_object('music', (
    select to_jsonb(array_agg(distinct n.name order by n.name)) from regexp_split_to_table(lower(e.attributes ->> 'music'), ',\s*') w
    join (values ('indie', 'Indie'), ('alternative', 'Indie'), ('new music', 'Indie'), ('electronic', 'Electronic'), ('psytrance', 'Electronic'), ('hardstyle', 'Electronic'), ('rock', 'Rock'), ('japanese rock', 'Rock'), ('latin rock', 'Rock'),
      ('latin rock', 'Latin'), ('metal', 'Metal'), ('pop', 'Pop'), ('mixed', 'Mixed'), ('jazz', 'Jazz'), ('folk', 'Folk'), ('world', 'World'), ('gnawa', 'World'), ('african music', 'World'), ('country', 'Country'), ('goth', 'Goth'), ('dark wave', 'Goth')) n(word, name) on n.word = trim(w))))
  from public.entity_types t where t.id = e.entity_type_id and t.key = 'festival' and jsonb_typeof(e.attributes -> 'music') = 'string' and e.status <> 'merged' and not e.overrides ? 'a.music';

-- Clubs that are here already, as venues of concerts. Putting a list live adds things and changes none.
update public.entities e set attributes = e.attributes || jsonb_build_object('music', v.music::jsonb)
  from (values
    ('wikidata', 'Q607212', '["Disco"]'), ('wikidata', 'Q136975', '["Techno", "House", "Dance and electronic"]'), ('wikidata', 'Q97623539', '["House", "Dance and electronic"]'), ('wikidata', 'Q1390959', '["House", "Dance and electronic"]'),
    ('wikidata', 'Q678186', '["Techno", "House", "Dance and electronic"]'), ('wikidata', 'Q456140', '["Rock"]'), ('wikidata', 'Q473695', '["Dance and electronic"]'), ('wikidata', 'Q561850', '["Punk"]'),
    ('wikidata', 'Q1427302', '["Dance and electronic"]'), ('wikidata', 'Q2304064', '["Rock"]'), ('wikidata', 'Q1458004', '["Punk"]'), ('wikidata', 'Q2111195', '["Dance and electronic"]'),
    ('wikidata', 'Q1028419', '["New wave", "House", "Dance and electronic"]'), ('wikidata', 'Q7769600', '["Rock"]'), ('wikidata', 'Q111556', '["Dance and electronic"]'), ('wikidata', 'Q1392467', '["Punk", "New wave"]'),
    ('wikidata', 'Q5204461', '["Dance and electronic"]'), ('wikidata', 'Q2339843', '["House", "Disco", "Dance and electronic"]'), ('wikidata', 'Q11855687', '["Pop", "Dance and electronic"]'), ('wikidata', 'Q30591492', '["Techno", "Dance and electronic"]'),
    ('wikidata', 'Q4827577', '["House", "Trance", "Techno", "Dance and electronic"]'), ('wikidata', 'Q35590763', '["Techno", "Dance and electronic"]'), ('wikidata', 'Q1943691', '["Rock"]'), ('wikidata', 'Q92602446', '["Techno", "House", "Dance and electronic"]'),
    ('wikidata', 'Q3110144', '["Rock"]'), ('wikidata', 'Q111627', '["Dance and electronic"]'), ('wikidata', 'Q7918905', '["Trance", "Techno", "Dance and electronic"]'), ('wikidata', 'Q6133636', '["Dance and electronic"]'),
    ('wikidata', 'Q3232750', '["Punk", "Rock", "Goth"]'), ('wikidata', 'Q3227508', '["Jazz"]'), ('wikidata', 'Q3413995', '["Dance and electronic"]'), ('wikidata', 'Q4036652', '["House", "Dance and electronic"]'),
    ('wikidata', 'Q7714188', '["Techno", "House", "Dance and electronic"]'), ('wikidata', 'Q5136789', '["Drum and bass", "House", "Hip-hop", "Reggae", "Dance and electronic"]'), ('wikidata', 'Q5357303', '["Pop"]'), ('wikidata', 'Q85794560', '["Dance and electronic"]'),
    ('wikidata', 'Q115651239', '["Dance and electronic"]'), ('wikidata', 'Q16890946', '["Goth", "Techno", "Dance and electronic"]'), ('wikidata', 'Q14710337', '["Country"]'), ('wikidata', 'Q8001264', '["Country"]'),
    ('wikidata', 'Q1586601', '["Techno", "Dance and electronic"]'), ('wikidata', 'Q383118', '["Jazz"]'), ('wikidata', 'Q3209830', '["Latin"]'), ('wikidata', 'Q7735292', '["Trance", "Dance and electronic"]'),
    ('wikidata', 'Q6789724', '["Dance and electronic"]'), ('wikidata', 'Q5694616', '["House", "Pop", "Dance and electronic"]'), ('wikidata', 'Q20876440', '["Dance and electronic"]'), ('wikidata', 'Q7747366', '["Indie", "Rock", "Metal"]'),
    ('wikidata', 'Q5385951', '["Punk", "New wave"]'), ('wikidata', 'Q7858049', '["Dance and electronic"]'), ('wikidata', 'Q5205728', '["Dance and electronic"]'), ('wikidata', 'Q6970037', '["Dance and electronic"]'),
    ('wikidata', 'Q16902253', '["Dance and electronic"]'), ('wikidata', 'Q20103353', '["Techno", "Dance and electronic"]'), ('wikidata', 'Q1390710', '["Techno", "House", "Dance and electronic"]')) v(source, key, music)
  where e.source = v.source and e.natural_key = v.key and not e.attributes ? 'music';

-- Their pills, also when somebody put one of the two lists live before this.
select public.refresh_list(l.id) from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
  where (t.key = 'festival' or l.category_id = (select g.id from public.entity_types g where g.key = public.heading_called('Clubbing'))) and l.owner_id is null;
