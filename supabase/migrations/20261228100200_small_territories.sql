-- Places with a code of their own that belong to another country, such as Guadeloupe, Guam and Gibraltar. 47 cities and
-- about 220 other things there were in no country at all. Like Hong Kong they have a flag and are a part of lists, but they are
-- on no list and count for no country (Alex, 26 Dec 2026). Names, codes and spots: Wikidata. Western Sahara stays out: whose it
-- is, is not ours to say.
set lock_timeout = '8s';

with v(name, slug, code, qid, lat, lng, continent) as (values
  ('Anguilla', 'anguilla', 'AI', 'Q25228', 18.2272, -63.0489, 'North America'),
  ('American Samoa', 'american-samoa', 'AS', 'Q16641', -14.2958, -170.7075, 'Oceania'),
  ('Aruba', 'aruba', 'AW', 'Q21203', 12.515, -69.975, 'North America'),
  ('Åland', 'aland', 'AX', 'Q5689', 60.25, 20.0, 'Europe'),
  ('Saint Barthélemy', 'saint-barthelemy', 'BL', 'Q25362', 17.8977, -62.8342, 'North America'),
  ('Bermuda', 'bermuda', 'BM', 'Q23635', 32.32, -64.74, 'North America'),
  ('Caribbean Netherlands', 'caribbean-netherlands', 'BQ', 'Q27561', 12.1833, -68.2333, 'North America'),
  ('Cocos (Keeling) Islands', 'cocos-keeling-islands', 'CC', 'Q36004', -12.1175, 96.895, 'Oceania'),
  ('Cook Islands', 'cook-islands', 'CK', 'Q26988', -21.2, -159.8, 'Oceania'),
  ('Christmas Island', 'christmas-island', 'CX', 'Q31063', -10.49, 105.6275, 'Oceania'),
  ('Falkland Islands', 'falkland-islands', 'FK', 'Q9648', -51.73, -59.22, 'South America'),
  ('Faroe Islands', 'faroe-islands', 'FO', 'Q4628', 61.9699, -6.8445, 'Europe'),
  ('French Guiana', 'french-guiana', 'GF', 'Q3769', 4.0, -53.0, 'South America'),
  ('Guernsey', 'guernsey', 'GG', 'Q25230', 49.45, -2.5833, 'Europe'),
  ('Gibraltar', 'gibraltar', 'GI', 'Q1410', 36.14, -5.35, 'Europe'),
  ('Guadeloupe', 'guadeloupe', 'GP', 'Q17012', 16.25, -61.5, 'North America'),
  ('Guam', 'guam', 'GU', 'Q16635', 13.5, 144.8, 'Oceania'),
  ('Isle of Man', 'isle-of-man', 'IM', 'Q9676', 54.235, -4.525, 'Europe'),
  ('Jersey', 'jersey', 'JE', 'Q785', 49.19, -2.11, 'Europe'),
  ('Cayman Islands', 'cayman-islands', 'KY', 'Q5785', 19.5, -80.5, 'North America'),
  ('Saint Martin', 'saint-martin', 'MF', 'Q126125', 18.0753, -63.06, 'North America'),
  ('Northern Mariana Islands', 'northern-mariana-islands', 'MP', 'Q16644', 16.705, 145.78, 'Oceania'),
  ('Martinique', 'martinique', 'MQ', 'Q17054', 14.65, -61.015, 'North America'),
  ('Montserrat', 'montserrat', 'MS', 'Q13353', 16.75, -62.2, 'North America'),
  ('New Caledonia', 'new-caledonia', 'NC', 'Q33788', -21.25, 165.3, 'Oceania'),
  ('Norfolk Island', 'norfolk-island', 'NF', 'Q31057', -29.0333, 167.9497, 'Oceania'),
  ('Niue', 'niue', 'NU', 'Q34020', -19.05, -169.9167, 'Oceania'),
  ('French Polynesia', 'french-polynesia', 'PF', 'Q30971', -17.7, -149.4, 'Oceania'),
  ('Saint Pierre and Miquelon', 'saint-pierre-and-miquelon', 'PM', 'Q34617', 46.85, -56.3, 'North America'),
  ('Réunion', 'reunion', 'RE', 'Q17070', -21.1144, 55.5325, 'Africa'),
  ('Saint Helena, Ascension and Tristan da Cunha', 'saint-helena-ascension-and-tristan-da-cunha', 'SH', 'Q192184', -15.9245, -5.7181, 'Africa'),
  ('Sint Maarten', 'sint-maarten', 'SX', 'Q26273', 18.0319, -63.0678, 'North America'),
  ('Turks and Caicos Islands', 'turks-and-caicos-islands', 'TC', 'Q18221', 21.78, -71.8, 'North America'),
  ('British Virgin Islands', 'british-virgin-islands', 'VG', 'Q25305', 18.445, -64.54, 'North America'),
  ('US Virgin Islands', 'us-virgin-islands', 'VI', 'Q11703', 18.3333, -64.8333, 'North America'),
  ('Wallis and Futuna', 'wallis-and-futuna', 'WF', 'Q35555', -14.3018, -178.1093, 'Oceania'),
  ('Mayotte', 'mayotte', 'YT', 'Q17063', -12.8431, 45.1383, 'Africa'))
insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes)
select t.id, v.name, v.slug, 'iso3166', v.code, v.lat, v.lng, jsonb_build_object('wikidata', v.qid)
from v join public.entity_types t on t.key = 'territory'
where not exists (select 1 from public.entities e where e.source = 'iso3166' and e.natural_key = v.code);

with v(code, continent) as (values
  ('AI', 'North America'), ('AS', 'Oceania'), ('AW', 'North America'), ('AX', 'Europe'), ('BL', 'North America'), ('BM', 'North America'), ('BQ', 'North America'), ('CC', 'Oceania'), ('CK', 'Oceania'), ('CX', 'Oceania'), ('FK', 'South America'), ('FO', 'Europe'), ('GF', 'South America'), ('GG', 'Europe'), ('GI', 'Europe'), ('GP', 'North America'), ('GU', 'Oceania'), ('IM', 'Europe'), ('JE', 'Europe'), ('KY', 'North America'), ('MF', 'North America'), ('MP', 'Oceania'), ('MQ', 'North America'), ('MS', 'North America'), ('NC', 'Oceania'), ('NF', 'Oceania'), ('NU', 'Oceania'), ('PF', 'Oceania'), ('PM', 'North America'), ('RE', 'Africa'), ('SH', 'Africa'), ('SX', 'North America'), ('TC', 'North America'), ('VG', 'North America'), ('VI', 'North America'), ('WF', 'Oceania'), ('YT', 'Africa'))
insert into public.containment_edges (child_id, parent_id, kind)
select e.id, c.id, 'geographic' from v
join public.entities e on e.source = 'iso3166' and e.natural_key = v.code
join public.entities c on c.source = 'iso3166' and c.natural_key = 'continent:' || v.continent
on conflict do nothing;

-- What lies there, as the files of the imports say it. The loader left the country out, because we didn't have it.
create temp table there on commit drop as
select distinct public.resolve_entity(e.id) as id, p.id as place
from (values
  ('ourairports', 'AI', '{TQPF}'),
  ('ourairports', 'AS', '{NSTU}'),
  ('ourairports', 'AW', '{TNCA}'),
  ('ourairports', 'BL', '{TFFJ}'),
  ('ourairports', 'BM', '{TXKF}'),
  ('ourairports', 'BQ', '{TNCB,TNCE,TNCS}'),
  ('ourairports', 'CC', '{YPCC}'),
  ('ourairports', 'CK', '{NCRG}'),
  ('ourairports', 'CX', '{YPXM}'),
  ('ourairports', 'FK', '{EGYP}'),
  ('ourairports', 'FO', '{EKVG}'),
  ('ourairports', 'GF', '{SOCA,SOOA,SOOM}'),
  ('ourairports', 'GG', '{EGJA,EGJB}'),
  ('ourairports', 'GI', '{LXGB}'),
  ('ourairports', 'GP', '{TFFM,TFFR}'),
  ('ourairports', 'GU', '{PGUM}'),
  ('ourairports', 'IM', '{EGNS}'),
  ('ourairports', 'JE', '{EGJJ}'),
  ('ourairports', 'KY', '{MWCB,MWCR}'),
  ('ourairports', 'MF', '{TFFG}'),
  ('ourairports', 'MP', '{PGRO,PGSN,PGWT}'),
  ('ourairports', 'MQ', '{TFFF}'),
  ('ourairports', 'MS', '{TRPG}'),
  ('ourairports', 'NC', '{NWWA,NWWD,NWWE,NWWL,NWWM,NWWR,NWWU,NWWV,NWWW}'),
  ('ourairports', 'NF', '{YSNF}'),
  ('ourairports', 'NU', '{NIUE}'),
  ('ourairports', 'PF', '{NTAA,NTAR,NTAT,NTGA,NTGB,NTGC,NTGF,NTGI,NTGJ,NTGK,NTGM,NTGT,NTGU,NTGV,NTHE,NTKR,NTMD,NTMN,NTTB,NTTG,NTTH,NTTM,NTTO,NTTP,NTTR}'),
  ('ourairports', 'PM', '{LFVP}'),
  ('ourairports', 'RE', '{FMEE,FMEP}'),
  ('ourairports', 'SH', '{FHAW,FHSH}'),
  ('ourairports', 'SX', '{TNCM}'),
  ('ourairports', 'TC', '{MBGT,MBNC,MBPV,MBSC}'),
  ('ourairports', 'VG', '{TUPJ,TUPW}'),
  ('ourairports', 'VI', '{TIST,TISX}'),
  ('ourairports', 'WF', '{NLWW}'),
  ('ourairports', 'YT', '{FMCZ}'),
  ('overture', 'AS', '{9dd34ddb-f4e7-4865-bb37-683ee7971a5f,d885f52b-40ef-41a9-8163-e95a9585d415}'),
  ('overture', 'AW', '{871c0880-c8b9-4836-b500-eded727fbeb3,8a62455e-7def-4ac5-b417-67b166731717,b8069b52-b50e-4366-abb3-720874815d25,de6062a9-078c-46d1-bd7c-c6fa8d7e9d83}'),
  ('overture', 'AX', '{d44865e5-8aca-49e4-ba90-79f00378644d}'),
  ('overture', 'BM', '{974b0420-69ef-4e58-9b65-3a5e828e9a91}'),
  ('overture', 'GF', '{56c4aafc-7fef-416d-b419-30d0ec2c4068,a145dd02-3a5f-480a-9b27-1bd6bfa846f6,c04c09f7-5ca6-4fa6-a2ff-de992988beb7,d0c26aaa-80d9-469d-8f40-c121f0ea0ae9}'),
  ('overture', 'GG', '{ae28662c-2465-47d4-8a53-a31acf81c1d0}'),
  ('overture', 'GI', '{4d556c0b-e5db-40cd-bc5a-96ac4fec7c6f}'),
  ('overture', 'GP', '{51494cff-514c-477d-92b6-0b52104a9b5d,a9f4c93e-e8e8-45a8-b3f7-341334de7198,bafadd72-51f1-4ea9-a60f-1f8e9d1bc6c1,dcdfbaa6-b3ff-41b9-ba4f-0615667bc6c9,e02e0f18-1b02-4953-8357-1ecb2e68ed8e,e31b159c-2191-4815-8835-400f32ab53c1,f16a501c-506c-4fa0-87ef-c0d1551eda0b,f9123dfe-bb62-4590-b513-859430acd46c}'),
  ('overture', 'GU', '{1bd510e6-12c5-446b-8d9f-154003af2276,569c98a7-3f18-4e9b-86d5-afe6584a9896,59defa3d-2da6-43ab-9cf7-3fe157cf5fa8,6acd3ca0-67ce-4f31-a2b4-eec72843c092,89589b0d-c44a-4865-aba1-c1fd918b2cc4,8c23dcbd-fe9f-42cc-87ad-a4e5fda16e12,9fe934eb-a214-41a1-8e80-f249b959239f,c40a8d67-8e71-46b7-9651-c26e7350e559,d5cb74c4-c053-4619-87b0-5e98c3a71751,e0d55c35-ae58-4c28-a9d9-701706a5dbc7,e1b54b44-be3b-4e25-82f2-bf71b45be5b0}'),
  ('overture', 'IM', '{c9945076-bc97-41f4-ad84-23044b44dc94,f5a8c1f3-a191-42af-933e-648b0e8c20c9}'),
  ('overture', 'JE', '{4ba55e2f-a227-46fb-bfd0-129f58eb0a81,6d74856e-903c-401b-93ac-ff174ef962b8}'),
  ('overture', 'MF', '{613ac7b9-af0b-4fa0-9fcd-8a5febccabec}'),
  ('overture', 'MP', '{40a18229-c102-4fc2-b9da-98927fb919cf}'),
  ('overture', 'MQ', '{2bb08248-db26-4942-9664-dbf815e111ed,2ec39bb4-9c4a-4353-8a5e-e8cac9dff53a,3b7fb034-fa91-4dee-adad-86e72ef1ac98,7a68d242-ce8b-4367-9774-2fe179e08f11,90ce20d0-7627-4c6a-8e03-a31ca3c8cc6c,9a38ff13-b1d5-4d6a-8a52-8a52cc08663f,b887d252-39b0-41f8-a551-80046c2b5bb6,cc083beb-abcc-4b12-897a-bd921a1e2ed8,d2a847f8-cc31-4286-9dad-c7159beec73a,e97f20d2-caf8-4e29-ba88-1ac075e0edff,fba2b1a4-9e16-4452-b707-7f142665fe1e}'),
  ('overture', 'NC', '{380576fc-1526-4b22-a0c1-2af70f6fdeb5,49970e23-b146-4ad1-a8ff-6f987a7f6037,58f48bcd-12c0-4ce7-b32c-33078c0b8486,765b90ee-85d9-4725-8e65-1664c6506a33,cc9b1d32-6fdc-4933-9e3e-5940abb44b61}'),
  ('overture', 'PF', '{1f131427-002b-4614-9ed3-1a147b374575,818e2c4b-b7f4-42b8-a0c6-3302bb5c9196,977c7920-1a59-4b83-97b2-64b291fc4804,a67039ac-5173-4d87-8077-42279bd10f09,acf5fb8b-9826-46db-8573-54b0a5da711a,cf825dd6-b1dc-48f5-80f8-1b7215cbc99d}'),
  ('overture', 'RE', '{1370c111-0f0d-4bde-a59e-728fd6acf52e,304f2c49-970d-490b-9e24-84775dc5d845,3b73de07-a2e3-432a-8403-436939f42d5e,43215fbe-c7eb-4bc4-8431-ca59d9ee1b9c,63779852-959e-47e7-a46e-aa34c46f0cc8,66099d51-4246-4285-a261-5b7c8be970a4,8a6b48eb-2b61-4584-a48e-f321c59278ab,99a40110-c14e-4c3d-a434-c800366fb78e,9e8b06ae-214d-4881-9ef5-011a798cf077,acedeb6a-65a0-4c6c-a548-3fcd5f17f58d,c5eaa268-7863-4e1a-9888-d89f7eada088,c9815a59-557a-463b-b926-4ba1de8b4769,cacaee65-96ba-4cce-b083-424235fb2a6f,d8bfb718-0c2e-4fd5-84dd-92a284236c33,ddaaa636-69c7-470c-9b18-790a6e3f4b74,e3479289-6ad3-415e-9bac-443639b8b5a4,ffe3d22a-aa09-4cf4-af87-4e9e402e56b2}'),
  ('overture', 'SX', '{34a2d0f9-a36c-4e5f-933d-4f7e86bae375,39773d84-3380-440c-9498-615a788d3703,b9505734-81e9-4a6f-b082-4fe0a8029414}'),
  ('overture', 'VI', '{0629b74f-56fd-427e-b4ef-6fb45157eafe,5f3f1c12-f7d9-41f1-9e04-4dd0cba5c1dc,8bc2fac1-f1e8-4ec0-a240-10ebd54998e8,afa365f6-22fa-49d1-987d-cd59e3c672ee,ca649a1b-d3f0-43a4-8859-8d09e83b2d1f}'),
  ('wikidata', 'AI', '{Q65130605}'),
  ('wikidata', 'AS', '{Q1019488,Q51678}'),
  ('wikidata', 'AW', '{Q131243,Q14628853,Q19259698,Q2028082,Q2665713,Q3083059,Q3558364,Q4734119,Q4785386,Q5773900,Q6888298,Q6976737}'),
  ('wikidata', 'BM', '{Q4892604}'),
  ('wikidata', 'CK', '{Q407760}'),
  ('wikidata', 'FO', '{Q1130410,Q151581,Q220587,Q946378}'),
  ('wikidata', 'GF', '{Q273312,Q44401,Q816739}'),
  ('wikidata', 'GG', '{Q1591410,Q885738}'),
  ('wikidata', 'GI', '{Q1410}'),
  ('wikidata', 'GP', '{Q167024,Q335322,Q660165,Q918874}'),
  ('wikidata', 'GU', '{Q1182147,Q2482473,Q2714489,Q30988,Q933714}'),
  ('wikidata', 'IM', '{Q13726612,Q140877582,Q17113508,Q18569,Q3681725,Q4912027,Q5475252,Q7593620}'),
  ('wikidata', 'JE', '{Q12060361,Q129385118,Q130262864,Q147738}'),
  ('wikidata', 'MF', '{Q200605}'),
  ('wikidata', 'MP', '{Q51679}'),
  ('wikidata', 'MQ', '{Q1758414,Q27729205,Q27729601,Q617806,Q81621,Q947069}'),
  ('wikidata', 'NC', '{Q33433791,Q33471720,Q408408,Q9733}'),
  ('wikidata', 'PF', '{Q130800,Q31928762}'),
  ('wikidata', 'RE', '{Q13648,Q1617681,Q1649363,Q1649370,Q249884,Q429770,Q47045,Q478215,Q662942,Q956943}'),
  ('wikidata', 'SH', '{Q6941011}'),
  ('wikidata', 'SX', '{Q1119913}'),
  ('wikidata', 'TC', '{Q4698234}'),
  ('wikidata', 'VI', '{Q51681,Q7525352,Q7857046,Q994719}')
) v(source, code, keys)
cross join unnest(v.keys::text[]) k(key)
join public.entities e on e.source = v.source and e.natural_key = k.key
join public.entities p on p.source = 'iso3166' and p.natural_key = v.code
where not e.overrides ? 'countries';
insert into public.containment_edges (child_id, parent_id, kind) select id, place, 'geographic' from there on conflict do nothing;

select public.refresh_entities(array(
  select id from there union
  select e.id from public.entities e join public.entity_types t on t.id = e.entity_type_id where t.key = 'territory'));
