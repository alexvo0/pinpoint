set lock_timeout = '8s';
-- Stored keys so long lists sort and search without working out every name again (McDonald's: 41,000 rows).
-- sort_key: no leading punctuation or article, no accents, lower case, byte order. name_key: what search compares.
alter table public.entities
  add column sort_key text collate "C" generated always as
    (public.f_unaccent(regexp_replace(canonical_name, '^[^[:alnum:]]+|^(The|De|La|Le|Il|El) ', '', 'gi'))) stored,
  add column name_key text generated always as (public.f_unaccent(canonical_name)) stored;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, 'regexp_replace(e.canonical_name, ''^[^[:alnum:]]+|^(The|De|La|Le|Il|El) '', '''', ''gi'') as sort_name') = 0
     or strpos(d, 'public.f_unaccent(name) like') = 0 or strpos(d, 'lower(sort_name), entity_id') = 0 then
    raise exception 'my_list_page has changed';
  end if;
  d := replace(d, 'regexp_replace(e.canonical_name, ''^[^[:alnum:]]+|^(The|De|La|Le|Il|El) '', '''', ''gi'') as sort_name',
               'e.sort_key as sort_name, e.name_key');
  d := replace(d, 'public.f_unaccent(name) like', 'name_key like');
  d := replace(d, 'lower(sort_name), entity_id', 'sort_name, entity_id');
  execute d;
end $$;
