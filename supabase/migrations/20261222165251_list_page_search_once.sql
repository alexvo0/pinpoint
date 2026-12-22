set lock_timeout = '8s';
-- Work out the search pattern once, not once per row.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, 'name_key like ''%'' || public.f_unaccent(trim(p_q)) || ''%''') = 0 then raise exception 'my_list_page has changed'; end if;
  execute replace(d, 'name_key like ''%'' || public.f_unaccent(trim(p_q)) || ''%''',
                     'name_key like (select ''%'' || public.f_unaccent(trim(p_q)) || ''%'')');
end $$;
