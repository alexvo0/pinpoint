set lock_timeout = '8s';
-- Taiwan and Kosovo count as countries (Alex, 25 Dec 2026): 197 on the list Countries. Taiwan was a territory, Kosovo
-- was not here at all, so what is there had no country.
do $$
declare
  v_country int := (select id from public.entity_types where key = 'country');
  v_list bigint := (select l.id from public.lists l join public.catalogues c on c.id = l.catalogue_id where l.slug = 'countries-of-the-world' and l.owner_id is null);
  v_kosovo bigint;
  v_there bigint[];
begin
  -- A database without the catalogue, such as one for tests, has nothing to change.
  if v_list is null or not exists (select 1 from public.entities where source = 'iso3166' and natural_key = 'TW') then return; end if;

  update public.entities set entity_type_id = v_country,
    attributes = attributes || '{"cca2": "TW", "cca3": "TWN", "region": "Asia", "subregion": "Eastern Asia", "capital": "Taipei", "officialName": "Republic of China", "unMember": false}'
    where source = 'iso3166' and natural_key = 'TW';

  insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes)
    values (v_country, 'Kosovo', 'country-kosovo', 'iso3166', 'XK', 42.6, 20.9,
      '{"cca2": "XK", "cca3": "XKX", "region": "Europe", "subregion": "Southeast Europe", "capital": "Pristina", "officialName": "Republic of Kosovo", "unMember": false, "wikidata": "Q1246"}')
    returning id into v_kosovo;
  insert into public.containment_edges (child_id, parent_id, kind)
    select v_kosovo, c.id, 'geographic' from public.entities c join public.entity_types t on t.id = c.entity_type_id and t.key = 'continent' where c.canonical_name = 'Europe';

  -- What our files place in Kosovo, and the monastery that UNESCO lists under Serbia: the app says where a thing is.
  select array_agg(e.id) into v_there from public.entities e join (values
    ('ourairports', 'BKPR'), ('wikidata', 'Q16854755'), ('wikidata', 'Q16334463'), ('unesco', '724-001'),
    ('overture', '14970624-76b9-49cf-92b2-195ccc5f8be5'), ('overture', '4efdcc1c-a0c9-4b06-966e-4ee5904b781b'),
    ('overture', '46c09c60-67e4-4361-8c88-150327d4a3d9'), ('overture', '025a87c6-4d6f-4778-b83b-ed6ff1b38263'),
    ('overture', '66ee8c9c-25a2-4fc5-bc93-09b87a4730c0'), ('overture', '97184c7b-6dd6-48cf-b90f-b562e6a967a5'),
    ('overture', '0abf27b4-14c6-4864-a376-c2282708d436'), ('overture', '6b098031-e8b8-4e1d-8042-f314cb4b96f9')
  ) v(source, key) on v.source = e.source and v.key = e.natural_key;
  delete from public.containment_edges x using public.entities c, public.entities p
    where c.id = x.child_id and p.id = x.parent_id and c.source = 'unesco' and c.natural_key = '724-001' and p.source = 'iso3166' and p.natural_key = 'RS';
  insert into public.containment_edges (child_id, parent_id, kind)
    select x, v_kosovo, 'geographic' from unnest(v_there) x on conflict do nothing;

  insert into public.list_members (list_id, entity_id)
    select v_list, e.id from public.entities e where e.source = 'iso3166' and e.natural_key in ('TW', 'XK') on conflict do nothing;
  update public.lists set description = 'Every UN member state plus Vatican City, Palestine, Taiwan and Kosovo.',
    based_on_note = 'UN member states, plus Vatican City, Palestine, Taiwan and Kosovo' where id = v_list;

  perform public.refresh_entities(array[v_kosovo, (select id from public.entities where source = 'iso3166' and natural_key = 'TW')] || v_there);
  perform public.recompute_touched(array[v_kosovo, (select id from public.entities where source = 'iso3166' and natural_key = 'TW')], v_list);
end $$;
