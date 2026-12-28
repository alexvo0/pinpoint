-- Names of artists, films, books, series and video games move out of the database into files (Alex, 28 Dec 2026): 85 of the
-- 500 MB, for names somebody can only search. scripts/names makes the files, src/lib/known-names.ts searches them. The tables
-- known_artists and known_titles stay until the files have proven themselves; then a later migration takes them away.
insert into storage.buckets (id, name, public) values ('names', 'names', true) on conflict (id) do nothing;

-- The imports sign each name with this, so that my_take_name() can tell a name out of our files from one somebody made up.
create table public.name_secret (one boolean primary key default true check (one), secret text not null);
alter table public.name_secret enable row level security;
revoke all on public.name_secret from anon, authenticated;
insert into public.name_secret (secret) values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

-- The same sum as markOf() in scripts/names/build.mts.
create function public.name_mark(p_qid int, p_kind smallint, p_name text, p_by text, p_year smallint) returns text
language sql stable security definer set search_path = '' as $$
  select encode(substring(sha256(convert_to(s.secret || encode(sha256(convert_to(
    s.secret || concat_ws(chr(31), p_qid, p_kind, p_name, coalesce(p_by, ''), coalesce(p_year::text, '')), 'UTF8')), 'hex'), 'UTF8')) from 1 for 6), 'base64')
  from public.name_secret s
$$;

-- What a search in the files still has to know: which of these are a thing of ours already, and which kinds are a category.
create function public.names_ours(p_qids int[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ours', (select coalesce(jsonb_agg(q), '[]') from (select distinct unnest(p_qids[1:100]) as q) x where public.title_thing(q) is not null),
    'kinds', (select coalesce(jsonb_agg(t.key), '[]') from public.entity_types t where t.key in ('film', 'book', 'series', 'video_game', 'artist') and t.merged_into_id is null))
$$;

-- The thing for one of them, made the first time somebody picks it. The server reads the name from the file; the mark proves it.
create function public.my_take_name(p_qid int, p_kind smallint, p_name text, p_by text, p_year smallint, p_mark text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_type int; v_list bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  v_id := public.title_thing(p_qid);
  if v_id is not null then return v_id::text; end if;
  if p_mark is distinct from public.name_mark(p_qid, p_kind, p_name, p_by, p_year) then raise exception 'That name is not there any more'; end if;
  select id into v_type from public.entity_types where key = (array['film', 'book', 'series', 'video_game', 'artist'])[p_kind] and merged_into_id is null;
  if v_type is null then raise exception 'That name is not there any more'; end if;
  insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, attributes, status)
    values (v_type, p_name, public.slugify(p_name), 'wikidata', 'https://www.wikidata.org/wiki/Q' || p_qid, 'Q' || p_qid,
      jsonb_strip_nulls(jsonb_build_object('wikidata', 'Q' || p_qid) || case when p_kind = 5 then '{}' else
        jsonb_build_object('year', p_year, (array['director', 'author', 'creator', 'make'])[p_kind], p_by) end), 'active')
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

revoke all on function public.name_mark(int, smallint, text, text, smallint), public.names_ours(int[]), public.my_take_name(int, smallint, text, text, smallint, text) from public, anon, authenticated;
grant execute on function public.names_ours(int[]), public.my_take_name(int, smallint, text, text, smallint, text) to authenticated;
