-- For who is new (Alex, 28 Dec 2026): the first search finds every title and artist we know by name, also before there is an
-- account, a list of places gets its addresses in one go, and the theme Games and Toys is called Games.
set lock_timeout = '8s';

update public.themes set name = 'Games' where key = 'games' and name = 'Games and Toys';

create or replace function pg_temp.put_in(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if strpos(d, p_old) = 0 then raise exception '%() has changed, look at this step again', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. Names only, from Wikidata, by the start of the name, from three letters and at most twelve at a time. Picking one still
-- needs an account. The app counts how often one connection asks (startTitles()).
select pg_temp.put_in('public.search_known_titles(text,text,integer)', 'length(q.s) >= 3 and auth.uid() is not null and', 'length(q.s) >= 3 and');
select pg_temp.put_in('public.search_known_artists(text,integer)', 'length(q.s) >= 3 and auth.uid() is not null', 'length(q.s) >= 3');
grant execute on function public.search_known_titles(text, text, integer), public.search_known_artists(text, integer) to anon;
-- The same for the names in files (names_in_files): which of them are a thing of ours, which anybody can see.
grant execute on function public.names_ours(int[]) to anon;

-- 2. Things you added by name that have no spot on the map yet, on a list you may change. placed: how many things there have one.
create function public.my_unplaced(p_list bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'placed', (select count(*) from public.list_members m where m.list_id = l.id and not m.excluded and m.lat is not null),
    'things', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id::text, 'name', x.canonical_name) order by x.rank nulls last, x.ordinal nulls first, x.id), '[]') from (
      select e.id, e.canonical_name, m.rank, m.ordinal from public.list_members m join public.entities e on e.id = m.entity_id
      where m.list_id = l.id and not m.excluded and not coalesce(m.which, false) and e.lat is null and e.created_by = auth.uid() and public.is_my_thing(e.id)
      order by m.rank nulls last, m.ordinal nulls first, e.id limit 100) x))
  from public.lists l where l.id = p_list and (l.owner_id = auth.uid() or l.owner_id is not null and l.taken_down_at is null
    and exists (select 1 from public.list_people p where p.list_id = l.id and p.user_id = auth.uid() and p.can_add))
$$;

-- 3. Gives many of them their place at once. The name stays as somebody typed it.
create function public.my_place_things(p_list bigint, p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare l public.lists; x jsonb; v_id bigint; v_ids bigint[] := '{}'; v_lat float8; v_lng float8;
begin
  l := public.addable_list(p_list);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100 then raise exception 'At most 100 addresses at a time'; end if;
  for x in select value from jsonb_array_elements(p_items) loop
    v_id := (x ->> 'id')::bigint; v_lat := (x ->> 'lat')::float8; v_lng := (x ->> 'lng')::float8;
    if not public.is_my_thing(v_id) or not exists (select 1 from public.list_members m where m.list_id = l.id and m.entity_id = v_id and not m.excluded) then
      raise exception 'Others use one of these too. Suggest an edit there instead'; end if;
    if not coalesce(v_lat between -90 and 90 and v_lng between -180 and 180, false) then raise exception 'That place is not on the map'; end if;
    if length(x ->> 'address') > 200 or length(x ->> 'city') > 100 then raise exception 'That address is too long'; end if;
    if x ->> 'osm' !~ '^[NWR][0-9]{1,15}$' or x ->> 'overture' !~ '^[0-9a-f]{10}$' or length(x ->> 'kind') > 60 then raise exception 'Unknown place'; end if;
    update public.entities e set lat = v_lat, lng = v_lng, updated_at = now(),
      attributes = e.attributes - array['address', 'city', 'osm', 'overture'] || jsonb_strip_nulls(jsonb_build_object('address', nullif(trim(x ->> 'address'), ''), 'city', nullif(trim(x ->> 'city'), ''),
        'osm', x ->> 'osm', 'overture', x ->> 'overture', 'kind', nullif(trim(x ->> 'kind'), '')))
      where e.id = v_id;
    if x ->> 'country' is not null then
      delete from public.containment_edges ce using public.entities c
        where ce.child_id = v_id and ce.kind = 'geographic' and c.id = ce.parent_id and c.source = 'iso3166' and c.natural_key !~ '-' and c.natural_key <> upper(x ->> 'country');
      insert into public.containment_edges (child_id, parent_id, kind)
        select v_id, public.resolve_entity(c.id), 'geographic' from public.entities c where c.source = 'iso3166' and c.natural_key = upper(x ->> 'country')
        on conflict do nothing;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if cardinality(v_ids) > 0 then perform public.refresh_entities(v_ids); end if;
  return cardinality(v_ids);
end $$;

-- 4. Of several things with one name the best known first: Paris in France before those in the United States. known: its
-- place in Cities, a list that takes everything of its kind and gives only the best known ones a number.
CREATE OR REPLACE FUNCTION public.my_match(p_names text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if cardinality(p_names) > 100 then raise exception 'At most 100 names at a time'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('name', n.name, 'exact', x.found, 'like', case when x.found is null then y.found end) order by n.o), '[]')
    from (select left(trim(u), 200) as name, public.f_unaccent(left(trim(u), 200)) as s, min(o) as o from unnest(p_names) with ordinality t(u, o) where trim(u) <> '' group by 1, 2) n
    left join lateral (
      select jsonb_agg(jsonb_build_object('id', h.id::text, 'name', h.canonical_name, 'type', h.key, 'country', public.entity_country_codes(h.id) ->> 0, 'known', h.known, 'mine', h.mine) order by h.known nulls last, h.id) as found from (
        select e.id, e.canonical_name, t.key, k.known, e.created_by is not distinct from v_me and e.status in ('draft', 'unchecked') as mine from (
          select i.id from public.entities i where public.f_unaccent(i.canonical_name) = n.s
          union select a.entity_id from public.entity_aliases a where public.f_unaccent(a.alias) = n.s) c
        join public.entities e on e.id = c.id join public.entity_types t on t.id = e.entity_type_id
        left join lateral (select min(m.rank) as known from public.list_members m join public.lists l on l.id = m.list_id
          where m.entity_id = e.id and not m.excluded and l.takes_all and l.is_official) k on true
        where e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
          and not exists (select 1 from public.list_members w where w.entity_id = e.id and w.which)
        order by k.known nulls last, e.id limit 8) h) x on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('id', h.id::text, 'name', h.canonical_name, 'type', h.key, 'country', public.entity_country_codes(h.id) ->> 0) order by h.sim desc, h.id) as found from (
        select e.id, e.canonical_name, t.key, extensions.word_similarity(n.s, public.f_unaccent(e.canonical_name)) as sim
        from public.entities e join public.entity_types t on t.id = e.entity_type_id
        where x.found is null and length(n.s) >= 3 and (e.status = 'active' or e.created_by = v_me and e.status in ('draft', 'unchecked')
          and not exists (select 1 from public.list_members w where w.entity_id = e.id and w.which))
          and n.s operator(extensions.<%) public.f_unaccent(e.canonical_name)
        order by sim desc, length(e.canonical_name), e.id limit 3) h) y on true);
end $function$;

revoke all on function public.my_unplaced(bigint), public.my_place_things(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.my_unplaced(bigint), public.my_place_things(bigint, jsonb) to authenticated;
