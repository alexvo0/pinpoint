-- A closed thing stays on its lists and says so (attributes.closed and attributes.reopens, see src/lib/closed.ts).
-- The list page sends both along with each row.
set lock_timeout = '8s';
do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, 'nullif(e.attributes->>''city'', '''') as city_attr') = 0 or strpos(d, '''street'', street, ') = 0 then
    raise exception 'my_list_page has changed';
  end if;
  d := replace(d, 'nullif(e.attributes->>''city'', '''') as city_attr',
    'nullif(e.attributes->>''city'', '''') as city_attr,
           e.attributes->>''closed'' as closed, e.attributes->>''reopens'' as reopens');
  d := replace(d, '''street'', street, ', '''closed'', closed, ''reopens'', reopens, ''street'', street, ');
  execute d;
end $$;
