-- Films, books, series and video games we know by name only (Alex, 27 Dec 2026), as known_artists does for artists: some
-- 400,000 names, that would never fit as things. One becomes a thing when somebody picks it.
-- scripts/import/known-titles.mts fills the table from Wikidata (CC0), title-details.mts the cast and so on of what was picked.
create table public.known_titles (
  qid integer primary key,
  -- How many Wikipedias write about it: the best known come first.
  pages smallint not null,
  -- 1 film, 2 book, 3 series, 4 video game (title_kind()).
  kind smallint not null check (kind between 1 and 4),
  year smallint,
  name text not null,
  -- Who made it: director, author, creator or studio. With the year it tells two of one name apart.
  maker text
);
alter table public.known_titles enable row level security;
revoke all on public.known_titles from anon, authenticated;

-- What a search compares: without accents, capitals and the article in front. Not kept in the table but only in the index, for room.
create function public.plain_title(p text) returns text language sql immutable strict parallel safe set search_path = '' as $$
  select regexp_replace(public.f_unaccent(trim(p)), '^(the|a|an) +', '')
$$;
create index known_titles_plain on public.known_titles (public.plain_title(name) text_pattern_ops);

create function public.title_kind(p smallint) returns text language sql immutable strict parallel safe set search_path = '' as $$
  select (array['film', 'book', 'series', 'video_game'])[p]
$$;

-- What we have from another source than Wikidata (winners of prizes) is told by the id in its attributes.
create index entities_wikidata_elsewhere on public.entities ((attributes ->> 'wikidata')) where source = 'curated' and attributes ? 'wikidata';

create function public.title_thing(p_qid integer) returns bigint language sql stable security definer set search_path = '' as $$
  select public.resolve_entity(coalesce(
    (select e.id from public.entities e where e.source = 'wikidata' and e.natural_key = 'Q' || p_qid),
    (select min(e.id) from public.entities e where e.source = 'curated' and e.attributes ? 'wikidata' and e.attributes ->> 'wikidata' = 'Q' || p_qid)))
$$;

-- By the start of the name, best known first; `p_kind` only of one kind. Those that are a thing of ours already are found as
-- things, and a kind shows up once it is a category (series and video games come with their first list).
create function public.search_known_titles(p_q text, p_kind text default null, p_limit int default 6) returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as materialized (select public.plain_title(left(p_q, 120)) as s),
  hits as materialized (
    select k.*, public.plain_title(k.name) = q.s as exact
    from q join public.known_titles k on public.plain_title(k.name) ~>=~ q.s and public.plain_title(k.name) ~<~ (q.s || chr(1114111))
    where length(q.s) >= 3 and auth.uid() is not null and (p_kind is null or public.title_kind(k.kind) = p_kind)
      and k.kind in (select n from generate_series(1, 4) n join public.entity_types t on t.key = public.title_kind(n::smallint) and t.merged_into_id is null)
    -- More than asked for: what we have already drops out below.
    order by exact desc, k.pages desc, k.name, k.qid limit 40
  )
  select coalesce(jsonb_agg(jsonb_build_object('qid', x.qid, 'name', x.name, 'type', public.title_kind(x.kind), 'about', nullif(concat_ws(', ', x.maker, x.year), ''))
    order by x.exact desc, x.pages desc, x.name, x.qid), '[]')
  from (select h.* from hits h where public.title_thing(h.qid) is null
    order by h.exact desc, h.pages desc, h.name, h.qid limit least(greatest(p_limit, 1), 12)) x
$$;

-- The thing for one of them, made the first time somebody picks it. Name and all come from the table, never from the app.
create function public.my_take_title(p_qid integer) returns text
language plpgsql security definer set search_path = '' as $$
declare k public.known_titles; v_id bigint; v_type int; v_list bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  v_id := public.title_thing(p_qid);
  if v_id is not null then return v_id::text; end if;
  select * into k from public.known_titles where qid = p_qid;
  select id into v_type from public.entity_types where key = public.title_kind(k.kind) and merged_into_id is null;
  if k.qid is null or v_type is null then raise exception 'That title is not there any more'; end if;
  insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, attributes, status)
    values (v_type, k.name, public.slugify(k.name), 'wikidata', 'https://www.wikidata.org/wiki/Q' || k.qid, 'Q' || k.qid,
      jsonb_strip_nulls(jsonb_build_object('wikidata', 'Q' || k.qid, 'year', k.year, (array['director', 'author', 'creator', 'make'])[k.kind], k.maker)), 'active')
    on conflict do nothing returning id into v_id;
  -- Somebody else picked the same one at this moment.
  if v_id is null then return public.title_thing(p_qid)::text; end if;
  -- Onto our catalogue of its kind, once that is live.
  select l.id into v_list from public.lists l join public.catalogues c on c.id = l.catalogue_id
    where c.entity_type_id = v_type and l.yours_first and l.is_official and l.visibility = 'public' order by l.id limit 1;
  if v_list is not null then insert into public.list_members (list_id, entity_id) values (v_list, v_id) on conflict do nothing; end if;
  perform public.refresh_entities(array[v_id]);
  return v_id::text;
end $$;

revoke all on function public.plain_title(text), public.title_kind(smallint), public.title_thing(integer), public.search_known_titles(text, text, int), public.my_take_title(integer) from public, anon, authenticated;
grant execute on function public.search_known_titles(text, text, int), public.my_take_title(integer) to authenticated;
