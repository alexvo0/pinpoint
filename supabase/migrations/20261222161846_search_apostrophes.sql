-- Search ignores apostrophes too ("mcdonalds" finds "McDonald's"), caps very broad matches, and finds lists.
-- (search_things is replaced again in 20261222161912_search_words.)
create or replace function public.f_unaccent(text) returns text
language sql immutable parallel safe strict set search_path to ''
as $$ select replace(replace(replace(extensions.unaccent('extensions.unaccent'::regdictionary, lower($1)), '''', ''), '’', ''), '`', '') $$;

reindex index public.entities_name_unaccent_trgm;
reindex index public.entity_aliases_unaccent_trgm;

-- Official lists whose name contains the words, the same way.
create or replace function public.search_lists(p_q text, p_limit int default 6)
returns setof bigint
language sql stable set search_path to ''
as $$
  select l.id from public.lists l
  where l.is_official and l.derived_from_entity_id is null and length(trim(p_q)) >= 2
    and public.f_unaccent(l.name) like '%' || public.f_unaccent(trim(p_q)) || '%'
  order by public.f_unaccent(l.name) like public.f_unaccent(trim(p_q)) || '%' desc, length(l.name)
  limit least(greatest(p_limit, 1), 20)
$$;
grant execute on function public.search_lists(text, int) to anon, authenticated;
