-- "Budapest" found none of the seven karting tracks there (Alex, 31 Dec 2026). A search inside a list looked at names and at the
-- cities things are linked to; about 20,000 places (nearly all karting tracks and airports, a fifth of the venues) only have
-- their town as words, `attributes.city`. Those count now too, and a city is also found by its other names: Cologne and Köln.

-- By kind and then by the beginning of the town, so a search reads only what it finds.
create index entities_town on public.entities (entity_type_id, public.f_unaccent(coalesce(attributes ->> 'city', attributes ->> 'town')) text_pattern_ops)
  where attributes ? 'city' or attributes ? 'town';

-- Things of these kinds in a town that begins with these words, and places (cities, countries) whose other name does.
-- Definer, because the row rule on entities keeps the index out of reach. Only ids, never a draft of somebody else.
create function public.town_candidates(p_types int[], p_q text) returns table (id bigint, is_place boolean)
language plpgsql stable security definer rows 100 set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  word text := public.f_unaccent(regexp_replace(trim(coalesce(p_q, '')), '\s+', ' ', 'g')); word_end text := word || chr(1114111);
  places int[] := array(select t.id from public.entity_types t where t.key in ('continent', 'country', 'territory', 'state', 'city'));
  v_city int := (select t.id from public.entity_types t where t.key = 'city');
  other bigint[]; cities bigint[]; also text[];
begin
  if length(word) < 3 then return; end if;
  other := array(select distinct a.entity_id from public.entity_aliases a join public.entities e on e.id = a.entity_id and e.status = 'active' and e.entity_type_id = any (places)
    where public.f_unaccent(a.alias) ~>=~ word and public.f_unaccent(a.alias) ~<~ word_end limit 100);
  return query select o, true from unnest(other) o;
  -- What else these cities are called, because a town is written as its own country does.
  cities := array(select e.id from public.entities e where e.name_key ~>=~ word and e.name_key ~<~ word_end and e.entity_type_id = v_city and e.status = 'active' order by length(e.name_key), e.id limit 30);
  also := array(
    select n.name from (
      select e.name_key as name from public.entities e where e.id = any (other) and e.entity_type_id = v_city
      union select public.f_unaccent(a.alias) from public.entity_aliases a join public.entities e on e.id = a.entity_id and e.entity_type_id = v_city where a.entity_id = any (cities || other)) n
    where length(n.name) > 2 and not starts_with(n.name, word));
  return query
    select f.id, false from unnest(p_types) t(id) cross join lateral (
      select e.id from public.entities e
      where e.entity_type_id = t.id and (e.attributes ? 'city' or e.attributes ? 'town')
        and public.f_unaccent(coalesce(e.attributes ->> 'city', e.attributes ->> 'town')) ~>=~ word and public.f_unaccent(coalesce(e.attributes ->> 'city', e.attributes ->> 'town')) ~<~ word_end
        and (e.status in ('active', 'unchecked') or e.created_by = (select auth.uid())) limit 4000) f;
  return query
    select f.id, false from unnest(p_types) t(id) cross join unnest(also) n(name) cross join lateral (
      select e.id from public.entities e
      where e.entity_type_id = t.id and (e.attributes ? 'city' or e.attributes ? 'town')
        and public.f_unaccent(coalesce(e.attributes ->> 'city', e.attributes ->> 'town')) = n.name
        and (e.status in ('active', 'unchecked') or e.created_by = (select auth.uid())) offset 0) f;
end $$;
revoke all on function public.town_candidates(int[], text) from public;
grant execute on function public.town_candidates(int[], text) to anon, authenticated;

-- What of a list is in a town or place that is called this. What isn't on the list falls away in whatever asks.
create function public.list_in_town(p_list bigint, p_q text, p_only bigint[] default null) returns setof bigint
language sql stable rows 100 set search_path = '' as $$
  with c as materialized (select * from public.town_candidates(array(select t.entity_type_id from public.list_types t where t.list_id = p_list), p_q))
  select c.id from c where not c.is_place and (p_only is null or c.id = any (p_only))
  union
  select m.entity_id from c cross join lateral (
    select x.entity_id from public.list_member_places x where x.list_id = p_list and x.place_id = c.id and (p_only is null or x.entity_id = any (p_only)) offset 0) m
  where c.is_place
$$;
revoke all on function public.list_in_town(bigint, text, bigint[]) from public;
grant execute on function public.list_in_town(bigint, text, bigint[]) to anon, authenticated;

-- my_list_page() and my_long_list_page() both ask this one, so they keep finding the same: a place and a name ("budapest silver"),
-- and now also a town by itself.
create or replace function public.list_place_and_name(p_list_id bigint, p_q text, p_only bigint[] default null) returns setof bigint
language plpgsql stable rows 100 set search_path = '' as $$
declare
  w text[] := array(select x from regexp_split_to_table(public.f_unaccent(trim(coalesce(p_q, ''))), '\s+') x where x <> '');
  n int := cardinality(w); k int; first_is_place boolean; place text; place_end text; pats text[];
begin
  if n < 1 or n > 8 then return; end if;
  return query select t from public.list_in_town(p_list_id, p_q, p_only) t;
  return query select t from public.address_candidates(array(select k.entity_type_id from public.list_types k where k.list_id = p_list_id), p_q) t where p_only is null or t = any (p_only);
  for k in 1 .. n - 1 loop
    foreach first_is_place in array array[true, false] loop
      place := array_to_string(case when first_is_place then w[: k] else w[k + 1 :] end, ' ');
      continue when length(place) < 3;
      place_end := place || chr(1114111);
      pats := public.word_patterns(array_to_string(case when first_is_place then w[k + 1 :] else w[: k] end, ' '));
      return query
        select pc.entity_id from (
          select x.entity_id from (
            select pe.id from public.entities pe
            where pe.name_key ~>=~ place and pe.name_key ~<~ place_end
              and exists (select 1 from public.list_place_counts c where c.list_id = p_list_id and c.place_id = pe.id offset 0) offset 0) pl
          cross join lateral (
            select x.entity_id from public.list_member_places x
            where x.list_id = p_list_id and x.place_id = pl.id and (p_only is null or x.entity_id = any (p_only)) offset 0) x
          union all
          select t from public.list_in_town(p_list_id, place, p_only) t) pc
        cross join lateral (select 1 from public.entities e where e.id = pc.entity_id and e.name_key like all (pats) offset 0) named;
    end loop;
  end loop;
end $$;

-- "K1 Speed Vanguard St" or "Nobel Road": the street counts too, in any order with the name and the town. Not for branches of a chain
-- like McDonald's (`brand`), whose own name has the street in it already; that keeps this index to a few thousand rows.
create index entities_address on public.entities using gin
  (public.f_unaccent(canonical_name || ' ' || coalesce(attributes ->> 'city', attributes ->> 'town', '') || ' ' || (attributes ->> 'address')) extensions.gin_trgm_ops)
  where attributes ? 'address' and not attributes ? 'brand';

create function public.address_candidates(p_types int[], p_q text) returns setof bigint
language plpgsql stable security definer rows 20 set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare pats text[] := public.word_patterns(p_q);
begin
  -- Three letters at a time is what the index knows, so without one such word it would read everything.
  if pats is null or cardinality(pats) > 8 or not exists (select 1 from unnest(pats) x where length(x) > 4) then return; end if;
  return query select e.id from public.entities e
    where e.attributes ? 'address' and not e.attributes ? 'brand'
      and public.f_unaccent(e.canonical_name || ' ' || coalesce(e.attributes ->> 'city', e.attributes ->> 'town', '') || ' ' || (e.attributes ->> 'address')) like all (pats)
      and e.entity_type_id = any (p_types) and (e.status in ('active', 'unchecked') or e.created_by = (select auth.uid())) limit 4000;
end $$;
revoke all on function public.address_candidates(int[], text) from public;
grant execute on function public.address_candidates(int[], text) to anon, authenticated;
