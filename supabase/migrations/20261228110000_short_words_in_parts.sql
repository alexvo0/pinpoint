-- Somebody who types "cities a" on the way to "cities amsterdam" asked for every place with an "a" in its name: thousands,
-- each looked up in the other names and in every list. That took four to ten seconds, and three searches were stopped.
-- One letter no longer finds places by itself, it only has to fit; two letters find how a word begins, as search_candidates() does.
set lock_timeout = '8s';

create or replace function public.search_places(p_words text[]) returns setof bigint
language plpgsql stable security definer rows 200 set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  word text;
  types integer[] := array(select t.id from public.entity_types t where t.key in ('continent', 'country', 'territory', 'state', 'city'));
begin
  foreach word in array p_words[1:12] loop
    continue when length(word) < 2;
    if length(word) = 2 then
      word := replace(word, '\', '\\');
      return query select e.id from public.entities e where e.status = 'active' and e.entity_type_id = any (types)
        and (public.f_unaccent(e.canonical_name) like word || '%' or public.f_unaccent(e.canonical_name) like '% ' || word || '%');
    else
      word := replace(word, '\', '\\');
      return query select e.id from public.entities e
        where e.status = 'active' and e.entity_type_id = any (types) and public.f_unaccent(e.canonical_name) like '%' || word || '%';
    end if;
    return query select e.id from public.entity_aliases a join public.entities e on e.id = a.entity_id
      where public.f_unaccent(a.alias) like word || '%' and e.status = 'active' and e.entity_type_id = any (types);
  end loop;
end $$;

do $do$
declare d text := pg_get_functiondef('public.search_list_parts(text,integer)'::regprocedure); a text; b text;
begin
  for a, b in values
    -- A short word fits where a word begins: `lead` is a space then, and nothing for a longer one.
    ($a$select replace(replace(x, '%', ''), '_', '') as word from$a$, $b$select replace(replace(x, '%', ''), '_', '') as word, case when length(x) < 3 then ' ' else '' end as lead from$b$),
    ($a$where e.name_key like '%' || w.word || '%'$a$, $b$where ' ' || e.name_key like '%' || w.lead || w.word || '%'$b$),
    ($a$public.f_unaccent(l.name) not like '%' || w.word || '%'$a$, $b$' ' || public.f_unaccent(l.name) not like '%' || w.lead || w.word || '%'$b$)
  loop
    if strpos(d, a) = 0 then raise exception 'search_list_parts() has changed, look at this step again: %', a; end if;
    d := replace(d, a, b);
  end loop;
  execute d;
end $do$;
