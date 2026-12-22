set lock_timeout = '8s';
-- "Logged last" (how long lists open): after your own ticks come things in countries you have been to, then A to Z.
do $$
declare d text;
  o1 text := '  base as (';
  o2 text := 'r.entity_id is not null and off.entity_id is null as done,';
  o3 text := 'case when p_sort = ''logged'' then coalesce(last_at, case when done then ''epoch''::timestamptz end) end desc nulls last,
      sort_name, entity_id
    limit';
  o4 text := 'case when p_sort = ''logged'' then coalesce(last_at, case when done then ''epoch''::timestamptz end) end desc nulls last,
        sort_name, entity_id) from shown';
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, o1) = 0 or strpos(d, o2) = 0 or strpos(d, o3) = 0 or strpos(d, o4) = 0 then raise exception 'my_list_page has changed'; end if;
  d := replace(d, o1, '  near as (
    select distinct pc.entity_id from public.list_member_places pc
    join r on r.entity_id = pc.place_id
    join public.entities pe on pe.id = pc.place_id
    join public.entity_types pt on pt.id = pe.entity_type_id and pt.key in (''country'', ''territory'')
    where pc.list_id = p_list_id and p_sort = ''logged''
  ),
  base as (');
  d := replace(d, o2, o2 || ' lm.entity_id in (select entity_id from near) as near,');
  d := replace(d, o3, 'case when p_sort = ''logged'' then coalesce(last_at, case when done then ''epoch''::timestamptz end) end desc nulls last,
      case when p_sort = ''logged'' then near end desc,
      sort_name, entity_id
    limit');
  d := replace(d, o4, 'case when p_sort = ''logged'' then coalesce(last_at, case when done then ''epoch''::timestamptz end) end desc nulls last,
        case when p_sort = ''logged'' then near end desc,
        sort_name, entity_id) from shown');
  execute d;
end $$;
