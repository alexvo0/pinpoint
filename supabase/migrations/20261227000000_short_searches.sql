-- A search with only words of one or two letters ("mu") read every name we have: the index knows three letters at a time.
-- That took one to eight seconds, right after somebody began to type. The index does know how a word begins, so such a
-- search now finds names and other names in which a word starts with those letters, those that start with them first.
set lock_timeout = '8s';

create or replace function public.search_candidates(p_q text) returns setof bigint
language sql stable security definer rows 200 set search_path = '' as $$
  with q as (select public.f_unaccent(trim(p_q)) as s),
  w as (select array_agg(replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') order by length(x) desc) as words, max(length(x)) as longest
        from q, unnest(regexp_split_to_array(q.s, '\s+')) x where length(x) >= 1),
  l as (select '%' || words[1] || '%' as one, '%' || coalesce(words[2], words[1]) || '%' as two, words[1] || '%' as starts, '% ' || words[1] || '%' as later,
          (select array_agg('%' || x || '%') from unnest(words) x) as pats, longest >= 3 as long
        from w, q where length(q.s) >= 2)
  (select e.id from l, public.entities e
   where l.long and e.status = 'active'
     and public.f_unaccent(e.canonical_name) like l.one
     and public.f_unaccent(e.canonical_name) like l.two
     and public.f_unaccent(e.canonical_name) like all (l.pats)
   limit 4000)
  union
  (select a.entity_id from l, public.entity_aliases a join public.entities e on e.id = a.entity_id and e.status = 'active'
   where l.long and public.f_unaccent(a.alias) like l.one limit 500)
  union
  (select e.id from l, public.entities e
   where not l.long and e.status = 'active' and public.f_unaccent(e.canonical_name) like l.starts and public.f_unaccent(e.canonical_name) like all (l.pats) limit 4000)
  union
  (select e.id from l, public.entities e
   where not l.long and e.status = 'active' and public.f_unaccent(e.canonical_name) like l.later and public.f_unaccent(e.canonical_name) like all (l.pats) limit 1000)
  union
  (select a.entity_id from l, public.entity_aliases a join public.entities e on e.id = a.entity_id and e.status = 'active'
   where not l.long and public.f_unaccent(a.alias) like l.starts limit 500);
$$;

-- New names first wait in a list beside the index, which every search reads from beginning to end. It had grown to nearly
-- 480 pages, for a search that needs ten. Emptied now, and from here on after 256 kB instead of 4 MB.
alter index public.entities_name_unaccent_trgm set (gin_pending_list_limit = 256);
alter index public.entity_aliases_unaccent_trgm set (gin_pending_list_limit = 256);
select gin_clean_pending_list('public.entities_name_unaccent_trgm'::regclass), gin_clean_pending_list('public.entity_aliases_unaccent_trgm'::regclass);
