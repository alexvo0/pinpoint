-- Search in a logical order (Alex, 2 Jan 2027): "Pro cyclocross races should probably be top". The order itself is worked out in
-- the app (src/lib/search-order.ts), from what explore_lists() gives. Here is what the back-end says about one search, and
-- which lists have places to follow.
set lock_timeout = '8s';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. A catalogue and a list of venues have parts whatever their length. It went by length alone, so people could follow
-- Sportives (302) in the Netherlands and Pro cyclocross races (124) not.
select pg_temp.put_in('public.list_follow_mode(bigint)', '<= 250 then', '<= 250 and not (l.yours_first or l.takes_hosts) then');
comment on column public.lists.follow_mode is 'whole = only the whole list, both = whole or a part, part = asks which part first. Empty: a catalogue and a list of venues both; any other up to 250 things whole, over 4,000 part, else both.';

-- 2. What the back-end says about one search.
create table public.list_searches (
  words text not null check (words = btrim(lower(words)) and length(words) between 2 and 80),
  list_id bigint not null references public.lists (id) on delete cascade,
  says text not null check (says in ('first', 'not', 'watch')),
  primary key (words, list_id, says)
);
comment on table public.list_searches is 'For one search, by the words as plain() writes them. first: this list goes first. not: it doesn''t belong there. watch: it should be first, and the page Search of the back-end says so when it isn''t.';
create unique index list_searches_one on public.list_searches (words, says) where says <> 'not';
create index list_searches_list on public.list_searches (list_id);
alter table public.list_searches enable row level security;
create policy "everybody reads" on public.list_searches for select to anon, authenticated using (true);
revoke all on public.list_searches from anon, authenticated;
grant select on public.list_searches to anon, authenticated;

select pg_temp.put_in('public.explore_lists()', $a$'lists', coalesce(($a$, $a$'searches', (select jsonb_object_agg(x.words, x.says) from (
      select s.words, jsonb_strip_nulls(jsonb_build_object('first', max(s.list_id) filter (where s.says = 'first'), 'not', jsonb_agg(s.list_id) filter (where s.says = 'not'))) as says
      from public.list_searches s where s.says <> 'watch' group by 1) x),
    'lists', coalesce(($a$);

-- The searches to watch from the start. Only the back-end changes them from here on.
insert into public.list_searches (words, list_id, says)
select x.words, l.id, 'watch' from (values
  ('cyclocross', 'pro-cyclocross-races'), ('superprestige', 'pro-cyclocross-races'), ('football', 'football-venues'), ('museums', 'museums'), ('tennis', 'tennis-tournaments'),
  ('running', 'runs'), ('books', 'books'), ('movies', 'films'), ('oscars', 'best-picture-winners'), ('restaurants', 'restaurants'), ('fast food', 'food-chains'), ('f1', 'formula-1-circuits'),
  ('concerts', 'concerts'), ('birds', 'animals'), ('cars', 'cars'), ('musicals', 'musicals'), ('ski', 'ski-resorts'), ('unesco', 'unesco-world-heritage-sites'), ('countries', 'countries-of-the-world'),
  ('airports', 'airports'), ('mountains', 'mountains'), ('lego', 'lego-sets'), ('castles', 'castles-and-palaces'), ('beer', 'trappist-breweries'), ('tour de france', 'grand-tours'),
  ('premier league', 'english-league-grounds'), ('nature', 'national-parks')
) x(words, slug) join public.lists l on l.slug = x.slug and l.is_official and l.derived_from_entity_id is null;

create function public.admin_searches() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('words', s.words, 'rows', s.rows) order by s.words), '[]')
    from (select x.words, jsonb_agg(jsonb_build_object('id', l.id::text, 'name', l.name, 'says', x.says) order by l.name, l.id) as rows
      from public.list_searches x join public.lists l on l.id = x.list_id group by 1) s);
end $$;

/* One thing about one search, on or off. first and watch are about one list each, so a new one takes the place of the old. */
create function public.admin_save_search(p_words text, p_list bigint, p_says text, p_on boolean) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_name text; l public.lists;
begin
  perform public.require_admin();
  p_words := btrim(lower(p_words));
  if coalesce(length(p_words), 0) not between 2 and 80 then raise exception 'Type at least two letters'; end if;
  if p_says is null or p_says not in ('first', 'not', 'watch') then raise exception 'Choose what it says'; end if;
  perform pg_advisory_xact_lock(hashtext('search ' || p_words));
  select * into l from public.lists where id = p_list;
  if l.id is null or (p_on and l.visibility <> 'public') or (p_on and p_says <> 'not' and not l.is_official) then raise exception 'Pick a list that is live'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('list', list_id, 'says', says) order by says, list_id), '[]') into v_old from public.list_searches where words = p_words;
  if p_on then
    -- It can't go first and not belong there.
    delete from public.list_searches where words = p_words and ((says = p_says and p_says <> 'not') or (list_id = p_list and (says, p_says) in (('first', 'not'), ('not', 'first'))));
    insert into public.list_searches values (p_words, p_list, p_says);
  else
    delete from public.list_searches where words = p_words and list_id = p_list and says = p_says;
  end if;
  if v_old = (select coalesce(jsonb_agg(jsonb_build_object('list', list_id, 'says', says) order by says, list_id), '[]') from public.list_searches where words = p_words) then return null; end if;
  return public.note_edit('search', null, null, p_words, l.name || case p_says when 'first' then case when p_on then ' first' else ' not first any more' end
    when 'not' then case when p_on then ' left out' else ' back in' end else case when p_on then ' watched' else ' not watched any more' end end,
    jsonb_build_object('words', p_words, 'rows', v_old));
end $$;

select pg_temp.put_in('public.admin_undo(bigint)', $a$when h.action = 'popular' then n.action = 'popular'$a$, $a$when h.action = 'popular' then n.action = 'popular'
        when h.action = 'search' then n.action = 'search' and n.before -> 'words' = b -> 'words'$a$);
select pg_temp.put_in('public.admin_undo(bigint)', $a$elsif h.action = 'keep_both' then$a$, $a$elsif h.action = 'search' then
    delete from public.list_searches where words = b ->> 'words';
    insert into public.list_searches select b ->> 'words', (x ->> 'list')::bigint, x ->> 'says' from jsonb_array_elements(b -> 'rows') x
      where exists (select 1 from public.lists y where y.id = (x ->> 'list')::bigint);
  elsif h.action = 'keep_both' then$a$);

revoke execute on function public.admin_searches(), public.admin_save_search(text, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_searches(), public.admin_save_search(text, bigint, text, boolean) to authenticated;
