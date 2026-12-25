-- A category is what somebody says they are into: Golf, not golf courses (Alex, 25 Dec 2026). What you tick is a kind of thing
-- (entity_types, as before): it is the small label on the thing, decides what a log asks and gives the first word for a tick.
--   entity_types.heading    what the kind is called as a category, "Golf". Empty: its plural.
--   entity_types.used_for   both; lists: only a category, nothing is one (Rugby); things: never a category by itself (Stadium).
--   lists.category_id       the category of this one list, where its things don't say it: rugby stadiums are Rugby.
--   lists.yours_first       nobody ticks this one off: it opens on what you logged, and the rest is found by searching (Concerts).
set lock_timeout = '8s';

alter table public.entity_types
  add column heading text,
  add column used_for text not null default 'both' check (used_for in ('both', 'lists', 'things'));
comment on column public.entity_types.heading is 'Its name as a category, what you are into: "Golf" for golf courses. Empty: the plural.';
comment on column public.entity_types.used_for is 'both; lists: a category for lists, no thing is one (Rugby); things: a kind of thing that is no category by itself (Stadium).';
alter table public.lists
  add column category_id int references public.entity_types (id),
  add column yours_first boolean not null default false;
create index lists_category_idx on public.lists (category_id) where category_id is not null;
comment on column public.lists.category_id is 'The category of this list. Empty: it follows from its things.';
comment on column public.lists.yours_first is 'Opens on what you logged; the rest is found by searching (Concerts).';

-- The categories that no thing is.
insert into public.entity_types (key, name, plural, heading, primitive, repeatable, status_labels, icon, hue, counted, words, used_for) values
  ('football', 'Football', 'things', 'Football', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'SoccerBall', 'football', 'visited', 'football, soccer, football grounds', 'lists'),
  ('rugby', 'Rugby', 'things', 'Rugby', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Football', 'nature', 'visited', 'rugby, rugby union, rugby league', 'lists'),
  ('cricket', 'Cricket', 'things', 'Cricket', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Cricket', 'cycling', 'visited', 'cricket, test match', 'lists'),
  ('american_football', 'American football', 'things', 'American football', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Football', 'burger', 'visited', 'american football, nfl, super bowl', 'lists'),
  ('basketball', 'Basketball', 'things', 'Basketball', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Basketball', 'lego', 'visited', 'basketball, nba', 'lists'),
  ('baseball', 'Baseball', 'things', 'Baseball', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Baseball', 'motor', 'visited', 'baseball, mlb, ballparks', 'lists'),
  ('ice_hockey', 'Ice hockey', 'things', 'Ice hockey', 'place', true, '{"logged":"Been here","wishlisted":"Want to go"}', 'Hockey', 'travel', 'visited', 'ice hockey, hockey, nhl', 'lists');
insert into public.entity_type_themes (entity_type_id, theme_id)
  select t.id, h.id from public.entity_types t cross join public.themes h
  where h.key = 'sports' and t.key in ('football', 'rugby', 'cricket', 'american_football', 'basketball', 'baseball', 'ice_hockey');

update public.entity_types t set heading = v.h from (values
  ('ski_resort', 'Skiing'), ('climb', 'Cycling'), ('race_track', 'Motorsport'), ('karting_track', 'Karting'), ('artist', 'Concerts'),
  ('musical', 'Theatre'), ('lego_set', 'LEGO'), ('whs', 'World Heritage'), ('car', 'Cars'), ('transport', 'Transport'),
  ('golf_course', 'Golf'), ('tennis_tournament', 'Tennis'), ('racecourse', 'Horse racing'), ('walk', 'Hiking')) v(k, h) where t.key = v.k;
update public.entity_types set used_for = 'things' where key in ('stadium', 'event', 'other');
update public.entity_types t set used_for = 'lists' where key = 'transport'
  and not exists (select 1 from public.entities e where e.entity_type_id = t.id) and not exists (select 1 from public.catalogues c where c.entity_type_id = t.id);

-- What stands under another one: continents with the countries, rail journeys with the airports, theatres with the musicals.
update public.entity_types t set shown_under_id = p.id from public.entity_types p
  where (t.key, p.key) in (('continent', 'country'), ('rail_journey', 'transport'), ('theatre', 'musical')) and t.shown_under_id is null;

-- Icons that fit better, only where nobody picked another one.
update public.entity_types set icon = 'PersonSimpleSki' where key = 'ski_resort' and icon = 'Mountains';
update public.entity_types set icon = 'SteeringWheel' where key = 'karting_track' and icon = 'FlagCheckered';
update public.entity_types set icon = 'Golf' where key = 'golf_course' and icon = 'Flower';
update public.entity_types set icon = 'TennisBall' where key = 'tennis_tournament' and icon = 'Trophy';
update public.entity_types set icon = 'Horse' where key = 'racecourse' and icon = 'Medal';
update public.entity_types set words = 'skiing, ski, snowboarding, winter sports' where key = 'ski_resort' and words is null;
-- A stadium is not only for football any more.
update public.entity_types set words = 'stadiums, grounds, arenas' where key = 'stadium' and words = 'stadiums, football, soccer, grounds, football grounds';

update public.themes set name = 'Games and Toys' where key = 'games' and name = 'Games';

update public.lists l set category_id = t.id from public.entity_types t, (values
  ('football-stadiums', 'football'), ('endurance-races', 'race_track'), ('rugby-stadiums', 'rugby'), ('test-cricket-grounds', 'cricket')) v(slug, k)
  where l.slug = v.slug and l.owner_id is null and t.key = v.k;
update public.lists l set yours_first = true from public.catalogues c join public.entity_types t on t.id = c.entity_type_id
  where l.catalogue_id = c.id and t.key = 'artist' and l.owner_id is null and l.derived_from_entity_id is null;

-- The themes of a list: its own, else those of its category.
create or replace view public.list_browse_themes with (security_invoker = true) as
select lt.list_id, lt.theme_id from public.list_themes lt
union all
select l.id, ett.theme_id
from public.lists l
left join public.catalogues c on c.id = l.catalogue_id
cross join lateral (
  select coalesce(c.entity_type_id, (
    select e.entity_type_id
    from public.list_members m join public.entities e on e.id = m.entity_id
    where m.list_id = l.id and not m.excluded
    group by e.entity_type_id
    order by count(*) desc, e.entity_type_id
    limit 1
  )) as entity_type_id
) k
join public.entity_types t on t.id = k.entity_type_id
join public.entity_type_themes ett on ett.entity_type_id = coalesce(l.category_id, t.shown_under_id, t.id)
where not exists (select 1 from public.list_themes x where x.list_id = l.id);

-- What a list can stand under: a category of its own, not one that shows under another.
create function public.heading_id(p_key text) returns int
language plpgsql stable security definer set search_path = '' as $$
declare v int;
begin
  if p_key is null then return null; end if;
  select id into v from public.entity_types where key = p_key and merged_into_id is null and shown_under_id is null and used_for <> 'things';
  if v is null then raise exception 'Pick a category'; end if;
  return v;
end $$;
revoke execute on function public.heading_id(text) from public, anon, authenticated;

-- For merging one category into another: which lists moved along, so it can be undone.
create function public.move_lists(p_from int, p_into int) returns jsonb
language sql security definer set search_path = '' as $$
  with u as (update public.lists set category_id = p_into where category_id = p_from returning id) select coalesce(jsonb_agg(id), '[]') from u;
$$;
revoke execute on function public.move_lists(int, int) from public, anon, authenticated;

create function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '% has changed, look at this step again: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $do$ begin
  perform pg_temp.put_in('public.explore_lists()', '''under'', u.key,', '''under'', coalesce((select g.key from public.entity_types g where g.id = l.category_id), u.key),');

  -- The back-end: categories.
  perform pg_temp.put_in('public.category_fields(integer)', '''counted'', t.counted,', '''counted'', t.counted, ''heading'', t.heading, ''used_for'', t.used_for,');
  perform pg_temp.put_in('public.write_category_fields(integer,jsonb)', 'elsif k = ''icon'' then', $n$elsif k = 'heading' then update public.entity_types set heading = left(s, 60) where id = p_id;
    elsif k = 'used_for' then
      if s = 'lists' and (exists (select 1 from public.entities where entity_type_id = p_id) or exists (select 1 from public.catalogues where entity_type_id = p_id)) then
        raise exception 'There are things of this kind, so it can not be for lists only'; end if;
      if s = 'things' and exists (select 1 from public.lists where category_id = p_id) then raise exception 'There are lists in this category. Move those first'; end if;
      update public.entity_types set used_for = s where id = p_id;
    elsif k = 'icon' then$n$);
  perform pg_temp.put_in('public.write_category_fields(integer,jsonb)', 'if exists (select 1 from public.entity_types where shown_under_id = p_id) then',
    'if exists (select 1 from public.lists where category_id = p_id) then raise exception ''There are lists in this category. Move those first''; end if;
        if exists (select 1 from public.entity_types where shown_under_id = p_id) then');
  perform pg_temp.put_in('public.admin_save_category(text,jsonb)', 'when ''logged'' then', 'when ''heading'' then ''name as a category'' when ''used_for'' then ''what it is for'' when ''logged'' then');
  perform pg_temp.put_in('public.admin_merge_category(text,text)', '  if p_from = ''city''', '  if ''lists'' in (a.used_for, b.used_for) and a.used_for <> b.used_for then raise exception ''One of these holds things and the other only lists''; end if;
  if p_from = ''city''');
  perform pg_temp.put_in('public.admin_merge_category(text,text)', '  update public.entity_types set merged_into_id = b.id',
    '  if exists (select 1 from public.lists where category_id = a.id) then
    if b.shown_under_id is not null or b.used_for = ''things'' then raise exception ''Pick a category that lists can stand under''; end if;
  end if;
  update public.entity_types set merged_into_id = b.id');
  perform pg_temp.put_in('public.admin_merge_category(text,text)', 'jsonb_build_object(''into'', b.id,', 'jsonb_build_object(''into'', b.id, ''lists'', public.move_lists(a.id, b.id),');
  perform pg_temp.put_in('public.admin_undo(bigint)', 'update public.entity_types set merged_into_id = null, shown_under_id = (b ->> ''shown_under'')::int where id = h.category_id;',
    'update public.entity_types set merged_into_id = null, shown_under_id = (b ->> ''shown_under'')::int where id = h.category_id;
    update public.lists set category_id = h.category_id where b -> ''lists'' @> to_jsonb(id) and category_id = (b ->> ''into'')::int;');
  perform pg_temp.put_in('public.admin_undo(bigint)', '       or exists (select 1 from public.catalogues where entity_type_id = h.category_id) then',
    '       or exists (select 1 from public.catalogues where entity_type_id = h.category_id) or exists (select 1 from public.lists where category_id = h.category_id) then');
  -- How many lists stand in it: by themselves, or because of their things.
  perform pg_temp.put_in('public.admin_categories()', 'select c.entity_type_id, count(*) as n from public.lists x join public.catalogues c on c.id = x.catalogue_id',
    'select coalesce(x.category_id, c.entity_type_id) as entity_type_id, count(*) as n from public.lists x join public.catalogues c on c.id = x.catalogue_id');

  -- The back-end: lists.
  perform pg_temp.put_in('public.admin_save_list(bigint,jsonb)', '''themes'', ''show_total'',', '''themes'', ''under'', ''yours_first'', ''show_total'',');
  perform pg_temp.put_in('public.admin_save_list(bigint,jsonb)', 'jsonb_build_object(''category'', v_type,', 'jsonb_build_object(''category'', v_type, ''under'', (select g.key from public.entity_types g where g.id = l.category_id),');
  perform pg_temp.put_in('public.admin_save_list(bigint,jsonb)', 'array[''category'', ''themes'']', 'array[''category'', ''under'', ''themes'']');
  perform pg_temp.put_in('public.admin_save_list(bigint,jsonb)', '    follow_mode = case', '    category_id = case when v_changed ? ''under'' then public.heading_id(v_changed ->> ''under'') else category_id end,
    yours_first = case when v_changed ? ''yours_first'' then (v_changed ->> ''yours_first'')::boolean else yours_first end,
    follow_mode = case');
  perform pg_temp.put_in('public.admin_list(bigint,text,text,int,int)', '''follow_mode'', l.follow_mode,',
    '''follow_mode'', l.follow_mode, ''under'', (select g.key from public.entity_types g where g.id = l.category_id), ''yours_first'', l.yours_first,');

  -- People's own lists.
  perform pg_temp.put_in('public.my_save_list(bigint,jsonb)', '''category'', ''themes'', ''details''', '''category'', ''under'', ''themes'', ''details''');
  perform pg_temp.put_in('public.my_save_list(bigint,jsonb)', '''category'', v_type,', '''category'', v_type, ''under'', (select g.key from public.entity_types g where g.id = l.category_id),');
  perform pg_temp.put_in('public.my_save_list(bigint,jsonb)', '    icon = case', '    category_id = case when v_new ? ''under'' then public.heading_id(v_new ->> ''under'') else category_id end,
    icon = case');
  perform pg_temp.put_in('public.my_own_list(bigint,text,int,int)', '''category'', public.list_category(l.id),',
    '''category'', public.list_category(l.id), ''under'', (select g.key from public.entity_types g where g.id = l.category_id),');
  perform pg_temp.put_in('public.my_copy_list(bigint)', 'icon, hue, tick_word, copied_from)', 'icon, hue, category_id, tick_word, copied_from)');
  perform pg_temp.put_in('public.my_copy_list(bigint)', 's.icon, s.hue, s.tick_word, s.id)', 's.icon, s.hue, s.category_id, s.tick_word, s.id)');
  perform pg_temp.put_in('public.leave_behind(public.lists)', 'icon, hue, show_total, tick_word, left_at)', 'icon, hue, category_id, show_total, tick_word, left_at)');
  perform pg_temp.put_in('public.leave_behind(public.lists)', 'l.hue, l.show_total,', 'l.hue, l.category_id, l.show_total,');

  -- A list that waits in the back-end can say its category (about.under). Then it gets that look too: a ball, not a stadium.
  perform pg_temp.put_in('public.admin_draft_start(bigint,boolean)', 'kind, visibility, default_order)
      values (v_cat, d.name, v_slug, d.about ->> ''description'', ''manual'', ''private'', d.about ->> ''order'')',
    'kind, visibility, default_order, category_id, icon, hue, yours_first)
      select v_cat, d.name, v_slug, d.about ->> ''description'', ''manual'', ''private'', d.about ->> ''order'', g.id, g.icon, g.hue, coalesce((d.about ->> ''yours_first'')::boolean, false)
      from (select 1) one left join public.entity_types g on g.id = public.heading_id(d.about ->> ''under'')');
end $do$;

-- Genres: a thing with several answers to one fact ----------------------------
-- An artist has several genres (attributes.genres, the main one first), and is in the part of each: Beyoncé is pop and soul.
alter table public.category_facts add column many boolean not null default false;
comment on column public.category_facts.many is 'The attribute is an array, and a thing is in the part of every answer.';
insert into public.category_facts (entity_type_id, key, own_name, many) select id, 'genres', '{} artists', true from public.entity_types where key = 'artist';

create or replace function public.fact_matches(p_attributes jsonb, p_fact text) returns boolean language sql immutable as $$
  select p_fact is null or coalesce(case jsonb_typeof(p_attributes -> split_part(p_fact, ':', 1))
    when 'array' then exists (select 1 from jsonb_array_elements_text(p_attributes -> split_part(p_fact, ':', 1)) a where lower(a) = split_part(p_fact, ':', 2))
    else lower(p_attributes ->> split_part(p_fact, ':', 1)) = split_part(p_fact, ':', 2) end, false)
$$;

create or replace function public.list_facts_of() returns table (list_id bigint, entity_id bigint, entity_type_id integer, key text, name text)
language sql stable as $$
  select m.list_id, m.entity_id, f.entity_type_id, f.key, a.name
  from public.category_facts f
  join public.catalogues c on c.entity_type_id = f.entity_type_id
  join public.lists l on l.catalogue_id = c.id
  join public.list_members m on m.list_id = l.id and not m.excluded
  join public.entities e on e.id = m.entity_id
  cross join lateral (
    select trim(e.attributes ->> f.key) as name where not f.many
    union select trim(x) from jsonb_array_elements_text(case when f.many and jsonb_typeof(e.attributes -> f.key) = 'array' then e.attributes -> f.key else '[]' end) x) a
  where a.name <> ''
$$;

do $do$ begin
  -- A catalogue (lists.yours_first) is told apart from a list in the back-end and in Explore.
  perform pg_temp.put_in('public.admin_lists(text,text,integer,integer)', '''imported'', b.last_synced_at is not null,', '''imported'', b.last_synced_at is not null, ''yours_first'', b.yours_first,');
  perform pg_temp.put_in('public.admin_lists(text,text,integer,integer)', 'when ''people'' then', 'when ''catalogues'' then l.yours_first when ''people'' then');
  perform pg_temp.put_in('public.admin_drafts()', '''name'', d.name,', '''name'', d.name, ''yours_first'', coalesce((d.about ->> ''yours_first'')::boolean, false),');
  perform pg_temp.put_in('public.admin_drafts()', '''icon'', d.about -> ''category'' ->> ''icon'', ''hue'', d.about -> ''category'' ->> ''hue'',',
    '''icon'', coalesce((select g.icon from public.entity_types g where g.key = d.about ->> ''under''), d.about -> ''category'' ->> ''icon''), ''hue'', coalesce((select g.hue from public.entity_types g where g.key = d.about ->> ''under''), d.about -> ''category'' ->> ''hue''),');
  perform pg_temp.put_in('public.admin_draft(bigint)', '''score'', d.about ->> ''score'',', '''score'', d.about ->> ''score'', ''yours_first'', coalesce((d.about ->> ''yours_first'')::boolean, false),');
  perform pg_temp.put_in('public.explore_lists()', '''show_total'', l.show_total,', '''show_total'', l.show_total, ''yours_first'', nullif(l.yours_first, false),');
  -- For how many it is known: things, not answers.
  perform pg_temp.put_in('public.list_facts(bigint,bigint)', 'sum(h.members)::int as known,', 'sum(h.members)::int as known,
                   case when exists (select 1 from public.category_facts f join public.category_types ft on ft.entity_type_id = f.entity_type_id and ft.key = f.key where ft.id = min(t.id) and f.many) then (
                     select count(distinct p.entity_id)::int from public.list_member_places p
                     where p.list_id = p_list and p.place_id = any (array_agg(t.id))
                       and (p_part is null or exists (select 1 from public.list_member_places w where w.list_id = p_list and w.entity_id = p.entity_id and w.place_id = p_part))) end as things,');
  perform pg_temp.put_in('public.list_facts(bigint,bigint)', '''known'', x.known,', '''known'', coalesce(x.things, x.known),');
  -- "Best K-pop artists" and "my favourite kpop bands" are about K-pop artists.
  perform pg_temp.put_in('public.type_by_name(text)', '''of'', ''every'')', '''of'', ''every'', ''best'', ''top'', ''favourite'', ''favorite'', ''favourites'', ''favorites'', ''ever'', ''i'', ''saw'', ''seen'') and w !~ ''^[0-9]+$''');
  perform pg_temp.put_in('public.type_by_name(text)', 'public.f_unaccent(left(p_name, 80))', 'regexp_replace(public.f_unaccent(left(p_name, 80)), ''\m([a-z])-(?=[a-z])'', ''\1'', ''g'')');
  perform pg_temp.put_in('public.type_by_name(text)', 'regexp_split_to_table(p.name_key,', 'regexp_split_to_table(regexp_replace(p.name_key, ''\m([a-z])-(?=[a-z])'', ''\1'', ''g''),');
  perform pg_temp.put_in('public.type_by_name(text)', 'public.f_unaccent(l.name || '' '' || p.own || '' '' || t.name)', 'regexp_replace(public.f_unaccent(concat_ws('' '', l.name, p.own, t.name, t.words)), ''\m([a-z])-(?=[a-z])'', ''\1'', ''g'')');
  perform pg_temp.put_in('public.type_by_name(text)', 'public.f_unaccent(l.name || '' '' || t.name)', 'public.f_unaccent(concat_ws('' '', l.name, t.name, t.words))');
end $do$;
drop function pg_temp.put_in(regprocedure, text, text);

-- The lists that wait in the back-end -------------------------------------------
update public.list_drafts d set about = jsonb_set(d.about, '{category}', d.about -> 'category' || v.c::jsonb) from (values
  ('racecourse', '{"heading": "Horse racing", "icon": "Horse", "words": "horse racing, horses, races"}'),
  ('walk', '{"heading": "Hiking", "words": "hiking, hike, walking, trails, treks"}'),
  ('golf_course', '{"heading": "Golf", "icon": "Golf", "words": "golf"}'),
  ('tennis_tournament', '{"heading": "Tennis", "icon": "TennisBall", "words": "tennis, atp, wta, grand slam"}'),
  ('theatre', '{"shown_under": "musical"}')) v(k, c)
  where d.status = 'waiting' and d.about -> 'category' ->> 'key' = v.k and d.about -> 'category' ? 'name';
update public.list_drafts set about = about || '{"under": "rugby"}' where status = 'waiting' and key = 'rugby_stadiums';
update public.list_drafts set about = about || '{"under": "cricket"}' where status = 'waiting' and key = 'test_cricket_grounds';
-- You don't follow a list of eleven thousand artists: you follow Concerts, and see who you saw.
update public.list_drafts set name = 'Concerts', about = about || '{"yours_first": true, "description": "Everyone you saw live."}' where status = 'waiting' and key = 'artists';
-- Four sports, so four lists (Alex, 25 Dec 2026). Madison Square Garden stands on two of them, and stays one thing.
do $$
declare v record; d public.list_drafts; v_new bigint; c text;
begin
  select * into d from public.list_drafts where key = 'us_canada_stadiums' and status = 'waiting' for update;
  if d.id is null then return; end if;
  select string_agg(quote_ident(column_name), ', ') into c from information_schema.columns
    where table_schema = 'public' and table_name = 'list_draft_things' and is_generated = 'NEVER' and column_name not in ('id', 'draft_id');
  for v in select * from (values
    ('nfl_stadiums', 'NFL stadiums', 'NFL', 'american_football', 'Where the clubs of the NFL play.'),
    ('nba_arenas', 'NBA arenas', 'NBA', 'basketball', 'Where the clubs of the NBA play.'),
    ('mlb_ballparks', 'MLB ballparks', 'MLB', 'baseball', 'Where the clubs of Major League Baseball play.'),
    ('nhl_arenas', 'NHL arenas', 'NHL', 'ice_hockey', 'Where the clubs of the NHL play.')) x(key, name, league, under, line) loop
    insert into public.list_drafts (kind, source, prepared_at, about, questions, groups, cities, key, name, answers)
      values (d.kind, d.source, d.prepared_at, d.about || jsonb_build_object('under', v.under, 'description', v.line), d.questions, d.groups, d.cities, v.key, v.name, d.answers) returning id into v_new;
    execute format('insert into public.list_draft_things (draft_id, %1$s) select $1, %1$s from public.list_draft_things where draft_id = $2 and attributes ->> ''league'' ~ (''\m'' || $3 || ''\M'')', c)
      using v_new, d.id, v.league;
  end loop;
  delete from public.list_drafts where id = d.id;
end $$;

-- Theatres too: nobody ticks off six thousand of them.
update public.list_drafts set about = about || '{"yours_first": true}' where status = 'waiting' and key = 'theatres';
-- Rugby and cricket grounds that went live before this get the look of their sport.
update public.lists l set icon = g.icon, hue = g.hue from public.entity_types g where g.id = l.category_id and g.key in ('rugby', 'cricket') and l.icon is null and l.hue is null;

-- The long lists of ours are catalogues too (Alex, 25 December 2026).
update public.lists set yours_first = true where owner_id is null and slug in ('airlines', 'airports', 'cars', 'karting-tracks', 'mcdonalds', 'museums', 'national-parks', 'race-tracks');
