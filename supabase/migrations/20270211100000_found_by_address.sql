-- "70 E Garfield Blvd, Chicago, IL 60615, United States" found no McDonald's, though it is on the list (Alex, 2 Jan 2027). The app
-- now asks again with the words that two maps agree on; here a street counts in every search, and for every branch of a chain.

-- A branch we know by another name ("Liverpool Street") has no street in its name any more, so those belong in the index too.
-- The others stay out, which keeps it small.
drop index public.entities_address;
create index entities_address on public.entities using gin
  (public.f_unaccent(canonical_name || ' ' || coalesce(attributes ->> 'city', attributes ->> 'town', '') || ' ' || (attributes ->> 'address')) extensions.gin_trgm_ops)
  where attributes ? 'address' and (not attributes ? 'brand' or strpos(canonical_name, attributes ->> 'address') = 0);

create or replace function public.address_candidates(p_types int[], p_q text) returns setof bigint
language plpgsql stable security definer rows 20 set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare pats text[] := public.word_patterns(p_q); longest text := (select x from unnest(pats) x order by length(x) desc limit 1);
begin
  -- Three letters at a time is what the index knows, so without one such word it would read everything.
  if pats is null or cardinality(pats) > 8 or not exists (select 1 from unnest(pats) x where length(x) > 4) then return; end if;
  return query select e.id from public.entities e
    where e.attributes ? 'address' and (not e.attributes ? 'brand' or strpos(e.canonical_name, e.attributes ->> 'address') = 0)
      -- The longest word by itself: an index can't look for all of them at once, so until now this read the whole kind.
      and public.f_unaccent(e.canonical_name || ' ' || coalesce(e.attributes ->> 'city', e.attributes ->> 'town', '') || ' ' || (e.attributes ->> 'address')) like longest
      and public.f_unaccent(e.canonical_name || ' ' || coalesce(e.attributes ->> 'city', e.attributes ->> 'town', '') || ' ' || (e.attributes ->> 'address')) like all (pats)
      and e.entity_type_id = any (p_types) and (e.status in ('active', 'unchecked') or e.created_by = (select auth.uid())) limit 4000;
end $$;

-- What a search through everything finds by its address: only with the number of the house and a word of the street in it, or
-- "formula 1" would bring every track at number 1. src/lib/shelf/answers.ts does the same for what stands in files.
create function public.address_hits(p_q text) returns setof bigint
language sql stable security definer rows 20 set search_path = '' as $$
  with w as materialized (select array(select x from regexp_split_to_table(public.f_unaccent(trim(coalesce(p_q, ''))), '\s+') x where x <> '') as all_words),
  n as materialized (select array(select x from w, unnest(w.all_words) x where x ~ '^[0-9]+$') as numbers, array(select x from w, unnest(w.all_words) x where x ~ '^[[:alpha:]]{3,}$') as names from w)
  select e.id from n cross join lateral (
      select public.address_candidates(array(select t.id from public.entity_types t), p_q) as id where cardinality(n.numbers) > 0 and cardinality(n.names) > 0) c
    join public.entities e on e.id = c.id and e.status = 'active'
    cross join lateral (select public.f_unaccent(e.attributes ->> 'address') as at) a
  where not exists (select 1 from unnest(n.numbers) x where a.at !~ ('(^|[^0-9])' || x || '([^0-9]|$)'))
    and exists (select 1 from unnest(n.names) x where strpos(a.at, x) > 0)
  limit 200
$$;
revoke all on function public.address_hits(text) from public, anon, authenticated;
grant execute on function public.address_hits(text) to service_role;

-- Both searches through everything (search_things() and my_log_things()) take what this one gives, whatever its name says.
do $$
declare d text := pg_get_functiondef('public.said_candidates(text)'::regprocedure); n text;
begin
  n := replace(d, E'begin\n  if cardinality(w) > 8', E'begin\n  return query select public.address_hits(left(p_q, 80));\n  if cardinality(w) > 8');
  if n = d then raise exception 'said_candidates() has changed'; end if;
  execute n;
end $$;

-- A place and the rest: the rest may be the street, for what is linked to its city and doesn't say the town itself (pubs).
do $$
declare d text := pg_get_functiondef('public.list_place_and_name(bigint, text, bigint[])'::regprocedure); n text;
begin
  n := replace(d, 'and e.name_key like all (pats) offset 0) named', $x$and (e.name_key like all (pats)
          or e.attributes ? 'address' and (not e.attributes ? 'brand' or strpos(e.canonical_name, e.attributes ->> 'address') = 0)
            and public.f_unaccent(e.canonical_name || ' ' || coalesce(e.attributes ->> 'city', e.attributes ->> 'town', '') || ' ' || (e.attributes ->> 'address')) like all (pats)) offset 0) named$x$);
  if n = d then raise exception 'list_place_and_name() has changed'; end if;
  execute n;
end $$;
