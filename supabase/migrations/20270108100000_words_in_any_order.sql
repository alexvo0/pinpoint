-- Search inside a list wanted the words in the order of our name: "don mueang airport" missed "Don Mueang International Airport" and
-- "kalverstraat amsterdam" found nothing (Alex, 28 Dec 2026). Now every word has to be in the name, in any order, and the place a thing
-- is in may stand before or behind them: "bangkok airport", "airport new york".

-- What each word has to look like in a name.
create function public.word_patterns(p_q text) returns text[]
language sql immutable set search_path = '' as $$
  select array_agg('%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  from regexp_split_to_table(public.f_unaccent(trim(coalesce(p_q, ''))), '\s+') x where x <> ''
$$;

-- Things on a list found by a place together with words of their name. From the place down, which for a city is a few hundred things; the
-- other way round reads everything called "street". One word has no place beside it. p_only: look only among these.
create function public.list_place_and_name(p_list_id bigint, p_q text, p_only bigint[] default null) returns setof bigint
language plpgsql stable rows 100 set search_path = '' as $$
declare
  w text[] := array(select x from regexp_split_to_table(public.f_unaccent(trim(coalesce(p_q, ''))), '\s+') x where x <> '');
  n int := cardinality(w); k int; first_is_place boolean; place text; pats text[];
begin
  if n < 2 or n > 8 then return; end if;
  for k in 1 .. n - 1 loop
    foreach first_is_place in array array[true, false] loop
      place := array_to_string(case when first_is_place then w[: k] else w[k + 1 :] end, ' ');
      continue when length(place) < 3;
      pats := public.word_patterns(array_to_string(case when first_is_place then w[k + 1 :] else w[: k] end, ' '));
      return query
        select pc.entity_id from (
          select pe.id from public.entities pe
          where pe.name_key ~>=~ place and pe.name_key ~<~ (place || chr(1114111))
            and exists (select 1 from public.list_place_counts c where c.list_id = p_list_id and c.place_id = pe.id offset 0) offset 0) pl
        cross join lateral (
          select x.entity_id from public.list_member_places x
          where x.list_id = p_list_id and x.place_id = pl.id and (p_only is null or x.entity_id = any (p_only)) offset 0) pc
        cross join lateral (select 1 from public.entities e where e.id = pc.entity_id and e.name_key like all (pats) offset 0) named;
    end loop;
  end loop;
end $$;

revoke execute on function public.word_patterns(text), public.list_place_and_name(bigint, text, bigint[]) from public;
grant execute on function public.word_patterns(text), public.list_place_and_name(bigint, text, bigint[]) to anon, authenticated;

do $$
declare
  page regprocedure := 'public.my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)'::regprocedure;
  long regprocedure := 'public.my_long_list_page(bigint,bigint,text,integer,integer,text,text,double precision,double precision)'::regprocedure;
  d text; a text;
begin
  d := pg_get_functiondef(page);
  a := 'as q),';
  if strpos(d, a) = 0 then raise exception 'my_list_page: words not found'; end if;
  d := replace(d, a, 'as q, public.word_patterns(p_q) as pats),');
  a := 'e2.name_key like ''%'' || qs.q || ''%'')';
  if strpos(d, a) = 0 then raise exception 'my_list_page: name not found'; end if;
  d := replace(d, a, 'e2.name_key like all (qs.pats))');
  a := 'or b.entity_id in (select entity_id from qplace)';
  if strpos(d, a) = 0 then raise exception 'my_list_page: place not found'; end if;
  execute replace(d, a, a || E'\n                 or b.entity_id in (select h from public.list_place_and_name(p_list_id, p_q, p_only) h)');

  d := pg_get_functiondef(long);
  a := 'select unnest(found)';
  if strpos(d, a) = 0 then raise exception 'my_long_list_page: names not found'; end if;
  execute replace(d, a, a || E'\n        union\n        select h from public.list_place_and_name(p_list_id, p_q) h');
end $$;
