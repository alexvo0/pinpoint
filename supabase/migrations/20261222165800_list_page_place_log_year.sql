set lock_timeout = '8s';
-- Rows say where a thing is (its city, else its country) and the year you logged it ("Paris, 2022").
do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, 'max(l.created_at) filter (where l.status = ''logged'') as last_at') = 0
     or strpos(d, 'mine.rating, mine.last_at,') = 0
     or strpos(d, '''wished'', wished, ''rating'', rating, ''year'', year,') = 0 then
    raise exception 'my_list_page has changed';
  end if;
  d := replace(d, 'max(l.created_at) filter (where l.status = ''logged'') as last_at',
    'max(l.created_at) filter (where l.status = ''logged'') as last_at,
           (max(extract(year from l.occurred_on)) filter (where l.status = ''logged''))::int as logged_year');
  d := replace(d, 'mine.rating, mine.last_at,', 'mine.rating, mine.last_at, mine.logged_year,');
  d := replace(d, '''wished'', wished, ''rating'', rating, ''year'', year,',
    '''wished'', wished, ''rating'', rating, ''year'', year, ''logged_year'', logged_year,
        ''place'', coalesce(
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = ''city''
           where cc.descendant_id = page.entity_id and cc.kind = ''geographic'' and cc.depth > 0 order by cc.depth, c.id limit 1),
          (select c.canonical_name from public.containment_closure cc
             join public.entities c on c.id = cc.ancestor_id
             join public.entity_types ct on ct.id = c.entity_type_id and ct.key = ''country''
           where cc.descendant_id = page.entity_id and cc.kind = ''geographic'' and cc.depth > 0 order by cc.depth, c.id limit 1)),');
  execute d;
end $$;
