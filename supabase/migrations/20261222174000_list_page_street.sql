set lock_timeout = '8s';
-- Branches (McDonald's) show their street as the name and their city below; the city comes from the
-- thing itself when no city place is linked yet.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, 'select p.*, e.canonical_name as name, e.slug, t.key as type_key') = 0
     or strpos(d, '''place'', coalesce(') = 0
     or strpos(d, 'order by cc.depth, c.id limit 1),
          (select c.canonical_name') = 0 then
    raise exception 'my_list_page has changed';
  end if;
  d := replace(d, 'select p.*, e.canonical_name as name, e.slug, t.key as type_key',
    'select p.*, e.canonical_name as name, e.slug, t.key as type_key,
           e.attributes->>''address'' as street, nullif(e.attributes->>''city'', '''') as city_attr');
  d := replace(d, 'order by cc.depth, c.id limit 1),
          (select c.canonical_name', 'order by cc.depth, c.id limit 1),
          city_attr,
          (select c.canonical_name');
  d := replace(d, '''place'', coalesce(', '''street'', street, ''place'', coalesce(');
  execute d;
end $$;
