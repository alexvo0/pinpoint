-- What Alex answered on the pages with everything of a kind (26 Dec 2026).
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. A list of ours that is only facts carries no mark: nobody chose what is on it. A catalogue never does (yours_first).
alter table public.lists add column if not exists picked boolean not null default true;
comment on column public.lists.picked is 'Off: everything there is of a kind (Countries), so nobody chose what is on it and it carries no mark.';
update public.lists set picked = false
  where owner_id is null and (yours_first or derived_from_entity_id is not null or slug in (
    'countries-of-the-world', 'continents', 'capital-cities', 'unesco-world-heritage-sites', 'national-parks', 'mcdonalds', 'cars', 'plane-types',
    'airports', 'airlines', 'karting-tracks', 'race-tracks', 'formula-1-circuits', 'tennis-tournaments', 'horse-racecourses', 'ski-resorts',
    'mlb-ballparks', 'nba-arenas', 'nfl-stadiums', 'nhl-arenas', 'test-cricket-grounds', 'best-picture-winners', 'booker-prize-winners',
    'pulitzer-prize-for-fiction-winners', 'international-booker-prize-winners', 'womens-prize-for-fiction-winners', 'the-world-s-50-best-restaurants', 'michelin-three-star-restaurants'));
grant select (picked) on public.lists to anon, authenticated;

select pg_temp.put_in('public.explore_lists()', '''official'', nullif(l.is_official, false),', '''official'', nullif(l.is_official, false), ''facts'', nullif(not l.picked, false),');
select pg_temp.put_in('public.admin_list(bigint, text, text, integer, integer)', '''yours_first'', l.yours_first,', '''yours_first'', l.yours_first, ''picked'', l.picked,');
select pg_temp.put_in('public.admin_save_list(bigint, jsonb)', '''yours_first'', ''show_total''', '''yours_first'', ''picked'', ''show_total''');
select pg_temp.put_in('public.admin_save_list(bigint, jsonb)', '    follow_mode = case', '    picked = case when v_changed ? ''picked'' then (v_changed ->> ''picked'')::boolean else picked end,
    follow_mode = case');

-- 2. The Grand Slams are only four, and still something people follow.
alter table public.category_types add column if not exists follow_few boolean not null default false;
comment on column public.category_types.follow_few is 'Can be followed with fewer than ten things: the four Grand Slams.';
select pg_temp.put_in('public.list_type_parts(bigint)', 'n.members >= 10', '(n.members >= 10 or t.follow_few)');
select pg_temp.put_in('public.explore_lists()', 'n.members >= 10 and (f.follow_only', '(n.members >= 10 or t.follow_few) and (f.follow_only');
update public.category_types set follow_few = true where key = 'level' and value = 'grand slam';
-- A list this short is followed whole, unless it says otherwise.
update public.lists set follow_mode = 'both' where slug = 'tennis-tournaments' and owner_id is null and follow_mode is null;

-- 3. London Museums goes: Museums has all of them and "Top museums in London" the best. It stays for the loader, out of sight
-- like a list that is not live yet, and what people logged stays theirs.
delete from public.list_follows where list_id = (select id from public.lists where slug = 'london-museums' and owner_id is null);
update public.lists set visibility = 'private' where slug = 'london-museums' and owner_id is null;
