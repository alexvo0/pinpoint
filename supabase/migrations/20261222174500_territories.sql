set lock_timeout = '8s';
-- Hong Kong, Macau, Taiwan and Puerto Rico: places with a flag that act like a country on rows, parts and search,
-- but are not countries, sit on no list and never count towards the Countries list (Alex, 22 Dec).
insert into public.entity_types (key, name, primitive, status_labels)
values ('territory', 'Territory', 'place', '{"logged": "Been here", "wishlisted": "Want to go"}')
on conflict (key) do nothing;

with t as (select id from public.entity_types where key = 'territory'),
v(name, slug, code, qid, lat, lng) as (values
  ('Hong Kong', 'hong-kong', 'HK', 'Q8646', 22.3193, 114.1694),
  ('Macau', 'macau', 'MO', 'Q14773', 22.1987, 113.5439),
  ('Taiwan', 'taiwan', 'TW', 'Q865', 23.6978, 120.9605),
  ('Puerto Rico', 'puerto-rico', 'PR', 'Q1183', 18.2208, -66.5901))
insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes)
select t.id, v.name, v.slug, 'iso3166', v.code, v.lat, v.lng, jsonb_build_object('wikidata', v.qid)
from t, v
where not exists (select 1 from public.entities e where e.source = 'iso3166' and e.natural_key = v.code);

with v(code, continent) as (values ('HK', 'Asia'), ('MO', 'Asia'), ('TW', 'Asia'), ('PR', 'North America')),
pairs as (
  select e.id as child_id, c.id as parent_id
  from v join public.entities e on e.source = 'iso3166' and e.natural_key = v.code
  join public.entities c on c.canonical_name = v.continent
  join public.entity_types ct on ct.id = c.entity_type_id and ct.key = 'continent'
)
insert into public.containment_edges (child_id, parent_id, kind)
select child_id, parent_id, 'geographic' from pairs
on conflict do nothing;

insert into public.containment_closure (descendant_id, ancestor_id, kind, depth)
select e.id, e.id, 'geographic', 0 from public.entities e
where e.source = 'iso3166' and e.natural_key in ('HK', 'MO', 'TW', 'PR')
on conflict do nothing;
insert into public.containment_closure (descendant_id, ancestor_id, kind, depth)
select ce.child_id, ce.parent_id, 'geographic', 1 from public.containment_edges ce
join public.entities e on e.id = ce.child_id
where e.source = 'iso3166' and e.natural_key in ('HK', 'MO', 'TW', 'PR') and ce.kind = 'geographic'
on conflict do nothing;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_list_page(bigint,bigint,text,text,text,int,int)'::regprocedure);
  if strpos(d, 'ct.key = ''country''') = 0 then raise exception 'my_list_page has changed'; end if;
  execute replace(d, 'ct.key = ''country''', 'ct.key in (''country'', ''territory'')');

  d := pg_get_functiondef('public.search_things(text,text,int)'::regprocedure);
  if strpos(d, 'ct.key = ''country''') = 0 then raise exception 'search_things has changed'; end if;
  execute replace(d, 'ct.key = ''country''', 'ct.key in (''country'', ''territory'')');

  d := pg_get_functiondef('public.list_parts(bigint)'::regprocedure);
  if strpos(d, 'select t.key as part_type') = 0 or strpos(d, 't.key in (''continent'', ''country'')') = 0 then
    raise exception 'list_parts has changed'; end if;
  d := replace(d, 'select t.key as part_type', 'select case when t.key = ''territory'' then ''country'' else t.key end as part_type');
  d := replace(d, 't.key in (''continent'', ''country'')', 't.key in (''continent'', ''country'', ''territory'')');
  execute d;
end $$;

-- A territory asks what a country asks and browses under the same themes.
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position, required, label_override, options_override)
select (select id from public.entity_types where key = 'territory'), f.field_key, f.placement, f.position, f.required, f.label_override, f.options_override
from public.entity_type_log_fields f join public.entity_types t on t.id = f.entity_type_id and t.key = 'country'
on conflict do nothing;
insert into public.entity_type_themes (entity_type_id, theme_id)
select (select id from public.entity_types where key = 'territory'), x.theme_id
from public.entity_type_themes x join public.entity_types t on t.id = x.entity_type_id and t.key = 'country'
on conflict do nothing;
