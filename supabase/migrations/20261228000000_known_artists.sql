-- Artists we know by name only (Alex, 26 Dec 2026: "We need way longer catalogue of artists"). A thing of ours takes
-- some 1.5 kB with all that hangs on it, a name here 200 bytes, so hundreds of thousands fit. One becomes a thing when
-- somebody picks it. scripts/import/known-artists.mts fills the table from Wikidata (CC0).
create table public.known_artists (
  qid integer primary key,
  name text not null,
  -- Without accents, capitals and "the": what a search compares.
  plain text not null,
  about text,
  -- How many Wikipedias write about them: the best known come first.
  pages smallint not null
);
create index known_artists_plain on public.known_artists (plain text_pattern_ops);
alter table public.known_artists enable row level security;
revoke all on public.known_artists from anon, authenticated;

create function public.plain_artist(p text) returns text language sql stable set search_path = '' as $$
  select regexp_replace(lower(public.f_unaccent(trim(p))), '^the ', '')
$$;

-- By the start of the name, best known first. Those that are a thing of ours already are found as things.
create function public.search_known_artists(p_q text, p_limit int default 6) returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as materialized (select public.plain_artist(left(p_q, 80)) as s)
  select coalesce(jsonb_agg(jsonb_build_object('qid', x.qid, 'name', x.name, 'about', x.about) order by x.exact desc, x.pages desc, x.name), '[]')
  from (
    select k.qid, k.name, k.about, k.pages, k.plain = q.s as exact
    from q join public.known_artists k on k.plain ~>=~ q.s and k.plain ~<~ (q.s || chr(1114111))
    where length(q.s) >= 3 and auth.uid() is not null
      and not exists (select 1 from public.entities e where e.source = 'wikidata' and e.natural_key = 'Q' || k.qid)
    order by exact desc, k.pages desc, k.name limit least(greatest(p_limit, 1), 12)
  ) x
$$;

-- The thing for one of them, made the first time somebody picks it. Name and all come from the table, never from the app.
create function public.my_take_artist(p_qid integer) returns text
language plpgsql security definer set search_path = '' as $$
declare k public.known_artists; v_id bigint; v_type int; v_list bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select id into v_id from public.entities where source = 'wikidata' and natural_key = 'Q' || p_qid;
  if v_id is not null then return public.resolve_entity(v_id)::text; end if;
  select * into k from public.known_artists where qid = p_qid;
  select id into v_type from public.entity_types where key = 'artist';
  if k.qid is null or v_type is null then raise exception 'That artist is not there any more'; end if;
  insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, attributes, status)
    values (v_type, k.name, public.slugify(k.name), 'wikidata', 'https://www.wikidata.org/wiki/Q' || k.qid, 'Q' || k.qid,
      jsonb_build_object('wikidata', 'Q' || k.qid), 'active')
    on conflict do nothing returning id into v_id;
  -- Somebody else picked the same one at this moment.
  if v_id is null then
    select id into v_id from public.entities where source = 'wikidata' and natural_key = 'Q' || p_qid;
    return v_id::text;
  end if;
  -- Onto our catalogue of artists, once that is live.
  select l.id into v_list from public.lists l join public.catalogues c on c.id = l.catalogue_id
    where c.entity_type_id = v_type and l.yours_first and l.is_official and l.visibility = 'public' order by l.id limit 1;
  if v_list is not null then insert into public.list_members (list_id, entity_id) values (v_list, v_id) on conflict do nothing; end if;
  perform public.refresh_entities(array[v_id]);
  return v_id::text;
end $$;

revoke all on function public.plain_artist(text), public.search_known_artists(text, int), public.my_take_artist(integer) from public, anon, authenticated;
grant execute on function public.search_known_artists(text, int), public.my_take_artist(integer) to authenticated;
