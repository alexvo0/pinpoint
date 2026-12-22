set lock_timeout = '8s';
-- Searching inside a list also finds things by where they are: "Italy" gives every park in Italy, a city name every thing in it.
-- Places match from the start of their name; the thing's own name anywhere.
do $$
declare d text; o text := 'then name_key like (select ''%'' || public.f_unaccent(trim(p_q)) || ''%'')';
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, o) = 0 then raise exception 'my_list_page has changed'; end if;
  execute replace(d, o, 'then (name_key like (select ''%'' || public.f_unaccent(trim(p_q)) || ''%'')
                 or entity_id in (select pc.entity_id from public.list_member_places pc
                                  join public.entities pe on pe.id = pc.place_id
                                  where pc.list_id = p_list_id and pe.name_key like (select public.f_unaccent(trim(p_q)) || ''%'')))');
end $$;
