-- Searching for a large city inside a very long list ("amsterdam" in McDonald's) took three seconds: 3,294 ms for 11 names, measured on
-- 29 Dec 2026. The end of the range was worked out inside the question (word || the last letter there is). Because of the row rule on
-- entities the database may only use the index for a comparison that can't tell anything about hidden rows, and putting texts together
-- isn't one of those, so it read every name from "amsterdam" on. Worked out beforehand, both ends go through the index (1 ms).

-- Changed inside the functions as they are now, so other changes to them stay.
do $do$
declare
  page regprocedure := 'public.my_list_page(bigint,bigint,text,text,text,integer,integer,text,bigint[],double precision,double precision)'::regprocedure;
  long regprocedure := 'public.my_long_list_page(bigint,bigint,text,integer,integer,text,text,double precision,double precision)'::regprocedure;
  named regprocedure := 'public.list_place_and_name(bigint,text,bigint[])'::regprocedure;
  d text; a text;
begin
  d := pg_get_functiondef(page);
  a := 'as q, public.word_patterns(p_q) as pats),';
  if strpos(d, a) = 0 then raise exception 'my_list_page: words not found'; end if;
  d := replace(d, a, $b$as q, public.word_patterns(p_q) as pats,
    nullif(public.f_unaccent(trim(coalesce(p_q, ''))), '') || chr(1114111) as q_end),$b$);
  a := 'pe.name_key ~<~ (qs.q || chr(1114111))';
  if strpos(d, a) = 0 then raise exception 'my_list_page: place not found'; end if;
  execute replace(d, a, 'pe.name_key ~<~ qs.q_end');

  d := pg_get_functiondef(long);
  a := 'found bigint[]; page jsonb;';
  if strpos(d, a) = 0 then raise exception 'my_long_list_page: declarations not found'; end if;
  d := replace(d, a, 'found bigint[]; word_end text := word || chr(1114111); page jsonb;');
  a := $a$        select pc.entity_id from public.list_member_places pc join public.entities pe on pe.id = pc.place_id
        where pc.list_id = p_list_id and pe.name_key ~>=~ word and pe.name_key ~<~ (word || chr(1114111)));$a$;
  if strpos(d, a) = 0 then raise exception 'my_long_list_page: place not found'; end if;
  execute replace(d, a, $b$        select pc.entity_id from (
          select pe.id from public.entities pe where pe.name_key ~>=~ word and pe.name_key ~<~ word_end
            and exists (select 1 from public.list_place_counts c where c.list_id = p_list_id and c.place_id = pe.id offset 0) offset 0) pl
        cross join lateral (select x.entity_id from public.list_member_places x where x.list_id = p_list_id and x.place_id = pl.id offset 0) pc);$b$);

  d := pg_get_functiondef(named);
  a := 'place text; pats text[];';
  if strpos(d, a) = 0 then raise exception 'list_place_and_name: declarations not found'; end if;
  d := replace(d, a, 'place text; place_end text; pats text[];');
  a := 'continue when length(place) < 3;';
  if strpos(d, a) = 0 then raise exception 'list_place_and_name: place not found'; end if;
  d := replace(d, a, a || E'\n      place_end := place || chr(1114111);');
  a := 'pe.name_key ~<~ (place || chr(1114111))';
  if strpos(d, a) = 0 then raise exception 'list_place_and_name: range not found'; end if;
  execute replace(d, a, 'pe.name_key ~<~ place_end');
end $do$;
