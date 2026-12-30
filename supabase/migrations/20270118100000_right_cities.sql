-- Counties, districts and ancient cities that stood in as the city of a McDonald's or a building: "Los Angeles County" for
-- Los Angeles, "Şahinbey district" for Gaziantep, "Hispalis" for Seville (Alex, 29 December 2026, on the lines of a list: "Seems like that should be
-- consistent"). They came from the addresses of McDonald's, where Wikidata has several things of one name.
-- Each is merged into the city that people mean, which is made first when we don't have it. What is in it moves along, and
-- so do logs, lists and other names, through the merge. The next load finds them through that merge as well.
--
-- They are written down like every merge in the back-end (catalogue_edits), one by one, and undoing one there also gives it
-- back what is in it.
create function public.give_back_inside(p_from bigint, p_into bigint, p_inside jsonb) returns void
language sql security definer set search_path = '' as $$
  delete from public.containment_edges e using jsonb_array_elements(p_inside -> 'edges') x
    where (x ->> 'new')::boolean and e.child_id = (x ->> 'id')::bigint and e.parent_id = p_into and e.kind = (x ->> 'kind')::public.containment_kind;
  insert into public.containment_edges (child_id, parent_id, kind)
    select (x ->> 'id')::bigint, p_from, (x ->> 'kind')::public.containment_kind from jsonb_array_elements(p_inside -> 'edges') x
    where exists (select 1 from public.entities where id = (x ->> 'id')::bigint) on conflict do nothing;
  delete from public.entity_locations l using jsonb_array_elements(p_inside -> 'spots') x
    where (x ->> 'new')::boolean and l.entity_id = (x ->> 'id')::bigint and l.place_id = p_into;
  insert into public.entity_locations (entity_id, place_id) select (x ->> 'id')::bigint, p_from from jsonb_array_elements(p_inside -> 'spots') x
    where exists (select 1 from public.entities where id = (x ->> 'id')::bigint) on conflict do nothing;
$$;
revoke execute on function public.give_back_inside(bigint, bigint, jsonb) from public, anon, authenticated;
do $$
declare d text := pg_get_functiondef('public.admin_undo(bigint)'::regprocedure); a text := 'perform public.undo_merge_rest(v_from, h.entity_id, b);';
begin
  if strpos(d, a) = 0 then raise exception 'admin_undo has changed, look at this step again'; end if;
  execute replace(d, a, a || '
    if b ? ''inside'' then perform public.give_back_inside(v_from, h.entity_id, b -> ''inside''); end if;');
end $$;

discard plans;
do $$
declare r record; v_from bigint; v_to bigint; v_type int := (select id from public.entity_types where key = 'city'); v_moved bigint[]; v_inside jsonb; v_edit bigint; q text;
begin
  -- An empty database, as in the tests, has nothing to put right.
  if not exists (select 1 from public.entities where source = 'wikidata' and natural_key = 'Q100422615') then return; end if;
  for r in select * from (values
    ('Q8717', 'Seville', 37.38861, -5.99500, array['Q100422615']), -- Hispalis
    ('Q8818', 'Valencia', 39.47000, -0.37639, array['Q9092331']), -- Valentia Edetanorum
    ('Q2807', 'Madrid', 40.41694, -3.70333, array['Q116232341']), -- Maŷrīṭ
    ('Q15095', 'Albacete', 38.99556, -1.85583, array['Q20012809']), -- Al-Basit
    ('Q15090', 'Lleida', 41.61667, 0.63333, array['Q108842690']), -- Iltrida
    ('Q14323', 'Mérida', 38.91583, -6.33333, array['Q1583842']), -- Augusta Emerita
    ('Q5836', 'Toledo', 39.86667, -4.03333, array['Q29574695']), -- Toletum
    ('Q11967', 'Huesca', 42.14010, -0.40890, array['Q3571446']), -- Bolskan
    ('Q7038', 'Girona', 41.98333, 2.81667, array['Q4897589']), -- Gerunda
    ('Q12273', 'Gijón', 43.52931, -5.67732, array['Q80349557']), -- Xixón City
    ('Q11125', 'Lugo', 43.01167, -7.55722, array['Q21095150']), -- Lucus Augusti
    ('Q10305', 'Zaragoza', 41.65000, -0.88333, array['Q3469665']), -- Salduie
    ('Q15696', 'Zamora', 41.50333, -5.75556, array['Q107658630']), -- Zamora city
    ('Q10400', 'Almería', 36.84167, -2.46389, array['Q112795541']), -- Almería city
    ('Q15088', 'Tarragona', 41.11750, 1.25278, array['Q116423012']), -- Tarragona City
    ('Q15695', 'Salamanca', 40.96500, -5.66417, array['Q116442617']), -- Salamanca City
    ('Q11953', 'Guadalajara', 40.63333, -3.16667, array['Q12833394']), -- Guadalajara City
    ('Q14317', 'Oviedo', 43.36250, -5.85028, array['Q21414421']), -- Oviedo City
    ('Q12246', 'Huelva', 37.25000, -6.95000, array['Q23984786']), -- Huelva city
    ('Q12233', 'Santander', 43.46667, -3.80000, array['Q23992498']), -- Santander City
    ('Q14318', 'Vitoria-Gasteiz', 42.84667, -2.67306, array['Q24008392']), -- Vitoria-Gasteiz City
    ('Q15098', 'Cuenca', 40.07167, -2.13444, array['Q24011583']), -- Cuenca city
    ('Q741765', 'San Fernando', 36.46661, -6.20097, array['Q24011931']), -- San Fernando City
    ('Q10282', 'Pamplona', 42.81667, -1.65000, array['Q24012386']), -- Pamplona city
    ('Q12225', 'Murcia', 37.98333, -1.13028, array['Q24019772']), -- Murcia City
    ('Q162615', 'Cartagena', 37.60194, -0.98417, array['Q29430296']), -- Cartagena Casco
    ('Q8810', 'Granada', 37.17500, -3.60000, array['Q3178642']), -- Granada metropolitan area
    ('Q8692', 'Bilbao', 43.26306, -2.93500, array['Q31913753']), -- Bilbao City
    ('Q15678', 'Cáceres', 39.47306, -6.37111, array['Q31915927']), -- Cáceres city
    ('Q15682', 'Cádiz', 36.53500, -6.29750, array['Q31915930']), -- Cádiz City
    ('Q49581', 'Jaca', 42.55000, -0.55000, array['Q31917158']), -- Jaca City
    ('Q8356', 'Valladolid', 41.65198, -4.72856, array['Q31925679']), -- Valladolid city
    ('Q9580', 'Burgos', 42.34083, -3.69972, array['Q43167665']), -- Burgos city
    ('Q14336', 'Teruel', 40.34361, -1.10722, array['Q55868696']), -- Teruel City
    ('Q15093', 'Ciudad Real', 38.98333, -3.91667, array['Q56241563']), -- Ciudad Real City
    ('Q190827', 'Autun', 46.95111, 4.29861, array['Q2871714']), -- Augustodunum
    ('Q241717', 'Anzio', 41.44722, 12.62833, array['Q16010710']), -- Antium
    ('Q58477', 'Capua', 41.10556, 14.21389, array['Q3136685']), -- ancient Capua
    ('Q13687', 'Enna', 37.56667, 14.26667, array['Q60181681']), -- Henna
    ('Q7342', 'Oświęcim', 50.03806, 19.22139, array['Q7341']), -- Auschwitz
    ('Q54757', 'Visby', 57.62900, 18.30711, array['Q1779992']), -- Hanseatic town of Visby
    ('Q1754', 'Stockholm', 59.32944, 18.06861, array['Q10436033', 'Q1245744', 'Q1781781', 'Q1782644', 'Q4413487']), -- Bromma city district, Kista, Sköndal, Årsta, Hägersten
    ('Q26772254', 'Kristiansand', 58.14671, 7.99560, array['Q2415']), -- Kristiansand Municipality
    ('Q25804', 'Trondheim', 63.44000, 10.40000, array['Q4559189']), -- Leinstrand Municipality
    ('Q1019481', 'Nykøbing Mors', 56.79810, 8.86220, array['Q502770']), -- Morsø Municipality
    ('Q663353', 'Oropos', 38.30278, 23.75444, array['Q11799323']), -- Oropos Municipality
    ('Q8686', 'Shanghai', 31.23250, 121.46917, array['Q125378']), -- Pudong New Area
    ('Q11736', 'Tianjin', 39.14667, 117.20556, array['Q708605']), -- Binhai New Area
    ('Q239', 'Brussels', 50.84667, 4.35167, array['Q240']), -- Brussels-Capital Region
    ('Q8684', 'Seoul', 37.56000, 126.99000, array['Q50382']), -- Dongdaemun District
    ('Q1020277', 'Junín', -34.58333, -60.95000, array['Q1038802']), -- Junín Partido
    ('Q1085', 'Prague', 50.08750, 14.42139, array['Q2750534']), -- Prague 9
    ('Q8969', 'Cancún', 21.16142, -86.82481, array['Q2279198']), -- Benito Juárez Municipality
    ('Q1020776', 'Cabo San Lucas', 22.89472, -109.91528, array['Q659516']), -- Los Cabos Municipality
    ('Q3926', 'Pretoria', -25.74639, 28.18806, array['Q1094207']), -- City of Tshwane Metropolitan Municipality
    ('Q536114', 'Carletonville', -26.35806, 27.39806, array['Q1921092']), -- Merafong City Local Municipality
    ('Q1017486', 'Bushbuckridge', -24.83333, 31.06667, array['Q670226']), -- Bushbuckridge Local Municipality
    ('Q65', 'Los Angeles', 34.05223, -118.24368, array['Q104994', 'Q1015874', 'Q1020942', 'Q1190590', 'Q1319697', 'Q1337818', 'Q14684044', 'Q2050326', 'Q2457268', 'Q2708222', 'Q290356', 'Q3113415', 'Q3503914', 'Q3506894', 'Q384807', 'Q4994419', 'Q7055628', 'Q7131498', 'Q7231645', 'Q7315195', 'Q769446', 'Q773853', 'Q7985390', 'Q8022724']), -- Los Angeles County, Sherman Oaks, Chatsworth, Encino, North Hollywood, Woodland Hills, Sun Valley, Northridge, Canoga Park, Tarzana, San Pedro, Granada Hills, Sunland-Tujunga, Sylmar, Mission Hills, Pacoima, North Hills, Panorama City, Porter Ranch, Reseda, Van Nuys, Venice, West Hills, Wilmington
    ('Q2714334', 'Wagoner', 35.95556, -95.37806, array['Q489457']), -- Wagoner County
    ('Q1994656', 'McAlester', 34.93306, -95.76639, array['Q495479']), -- Pittsburg County
    ('Q126624', 'Fort McMurray', 56.72639, -111.38028, array['Q1263195']), -- Regional Municipality of Wood Buffalo
    ('Q3476253', 'Sherwood Park', 53.52333, -113.30889, array['Q1768240']), -- Strathcona County
    ('Q1207513', 'Leduc', 53.25940, -113.54900, array['Q6512776']), -- Leduc County
    ('Q23025', 'Red Deer', 52.26806, -113.81111, array['Q7303993']), -- Red Deer County
    ('Q3054408', 'Simcoe', 42.83333, -80.30000, array['Q385229']), -- Norfolk County
    ('Q1982775', 'New Minas', 45.06860, -64.46890, array['Q671105']), -- Kings County
    ('Q1224586', 'Digby', 44.62083, -65.75833, array['Q507413']), -- Municipality of the District of Digby
    ('Q474178', 'Bridgewater', 44.37750, -64.51861, array['Q2367165']), -- Municipality of the District of Lunenburg
    ('Q1973829', 'Windsor', 44.98028, -64.12917, array['Q3567422']), -- West Hants Regional Municipality
    ('Q984088', 'Lac La Biche', 54.77030, -111.97900, array['Q2991293']), -- Lac La Biche County
    ('Q36312', 'Calgary', 51.04750, -114.06250, array['Q7356039']), -- Rocky View County
    ('Q1744046', 'Pincher Creek', 49.48564, -113.94822, array['Q7194925']), -- Municipal District of Pincher Creek No. 9
    ('Q1861', 'Bangkok', 13.75000, 100.51667, array['Q1019417', 'Q1019428', 'Q1019590', 'Q1025838', 'Q1267640', 'Q806453', 'Q999170']), -- Watthana, Wang Thonglang, Phasi Charoen, Pathum Wan, Dusit, Bang Phlat, Ratchathewi
    ('Q93338', 'Gaziantep', 37.06278, 37.37917, array['Q2195037', 'Q388703']), -- Şahinbey district, Şehitkâmil district
    ('Q48338', 'Kayseri', 38.72250, 35.48750, array['Q2670975']), -- Melikgazi district
    ('Q38545', 'Adana', 36.98636, 35.32529, array['Q272948', 'Q765123', 'Q524349']), -- Çukurova district, Yüreğir district, Seyhan
    ('Q35997', 'İzmir', 38.41273, 27.13838, array['Q2670720', 'Q2636596', 'Q894012', 'Q2672826', 'Q812591', 'Q1908058', 'Q1496685']), -- Karşıyaka district, Balçova district, Bornova district, Buca district, Bayraklı district, Çiğli district, Gaziemir district
    ('Q3640', 'Ankara', 39.93576, 32.83869, array['Q1021220', 'Q1029159', 'Q2055274']), -- Keçiören district, Etimesgut district, Mamak district
    ('Q168866', 'Eskişehir', 39.77667, 30.52056, array['Q3906371']), -- Tepebaşı district
    ('Q175323', 'Adapazarı', 40.77625, 30.40256, array['Q3906617', 'Q6044732']), -- Serdivan district, Erenler district
    ('Q170967', 'Denizli', 37.78333, 29.09639, array['Q420157', 'Q16895027']), -- Pamukkale district, Merkezefendi
    ('Q216912', 'Muğla', 37.21806, 28.36444, array['Q6817536']), -- Menteşe district
    ('Q134291', 'Mersin', 36.80000, 34.61667, array['Q1367930']), -- Mezitli
    ('Q6487', 'Antalya', 36.90812, 30.69556, array['Q727065']), -- Kepez
    ('Q406', 'Istanbul', 41.01000, 28.96028, array['Q197095', 'Q268983', 'Q284489', 'Q334924', 'Q340148', 'Q390637', 'Q459495', 'Q639014', 'Q639240', 'Q732923', 'Q739547', 'Q752528', 'Q753882', 'Q788634', 'Q791567', 'Q791607', 'Q794351', 'Q840258', 'Q857056', 'Q857107', 'Q932166', 'Q932886', 'Q938548']), -- Zeytinburnu, Esenyurt, Kağıthane, Ümraniye, Avcılar, Şişli, Beşiktaş, Kartal, Küçükçekmece, Fatih, Maltepe, Bakırköy, Ataşehir, Bahçelievler, Bayrampaşa, Başakşehir, Beykoz, Büyükçekmece, Pendik, Sarıyer, Güngören, Kadıköy, Tuzla
    ('Q84', 'London', 51.50722, -0.12750, array['Q122607', 'Q124230', 'Q146732', 'Q146858', 'Q149651', 'Q2344963', 'Q2453259', 'Q2545812', 'Q2679243', 'Q3634315', 'Q677762']) -- Bow, Paddington, Bexleyheath, Wembley, Edgware, Harlington, Surbiton, Feltham, Woodford Green, Barkingside, Colliers Wood
  ) x(qid, name, lat, lng, olds) loop
    v_to := public.resolve_entity((select id from public.entities where source = 'wikidata' and natural_key = r.qid and entity_type_id = v_type));
    foreach q in array r.olds loop
      v_from := (select id from public.entities where source = 'wikidata' and natural_key = q and entity_type_id = v_type and status <> 'merged');
      continue when v_from is null;
      if v_to is null then
        insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, lat, lng, attributes)
          values (v_type, r.name, public.slugify(r.name), 'wikidata', 'https://www.wikidata.org/wiki/' || r.qid, r.qid, r.lat, r.lng, jsonb_build_object('wikidata', r.qid))
          returning id into v_to;
        insert into public.containment_edges (child_id, parent_id, kind)
          select v_to, e.parent_id, e.kind from public.containment_edges e where e.child_id = v_from on conflict do nothing;
        perform public.refresh_entities(array[v_to]);
      end if;
      -- The catalogue Cities gives the best known ones a rank.
      update public.list_members m set rank = o.rank from public.list_members o
        where m.entity_id = v_to and o.entity_id = v_from and o.list_id = m.list_id and m.rank is null and o.rank is not null;
      select array_agg(distinct x.id) into v_moved from (
        select child_id as id from public.containment_edges where parent_id = v_from
        union all select entity_id from public.entity_locations where place_id = v_from) x;
      v_inside := jsonb_build_object(
        'edges', (select coalesce(jsonb_agg(jsonb_build_object('id', e.child_id, 'kind', e.kind, 'new', not exists (select 1 from public.containment_edges o
          where o.child_id = e.child_id and o.parent_id = v_to and o.kind = e.kind))), '[]') from public.containment_edges e where e.parent_id = v_from),
        'spots', (select coalesce(jsonb_agg(jsonb_build_object('id', l.entity_id, 'new', not exists (select 1 from public.entity_locations o
          where o.entity_id = l.entity_id and o.place_id = v_to))), '[]') from public.entity_locations l where l.place_id = v_from));
      insert into public.containment_edges (child_id, parent_id, kind)
        select child_id, v_to, kind from public.containment_edges where parent_id = v_from and child_id <> v_to on conflict do nothing;
      delete from public.containment_edges where parent_id = v_from;
      insert into public.entity_locations (entity_id, place_id)
        select entity_id, v_to from public.entity_locations where place_id = v_from on conflict do nothing;
      delete from public.entity_locations where place_id = v_from;
      v_edit := public.merge_into(v_from, v_to);
      update public.catalogue_edits set before = before || jsonb_build_object('inside', v_inside) where id = v_edit;
      perform public.refresh_entities(v_moved || v_from);
    end loop;
  end loop;

  -- The right place under the name of its municipality or district: only the name changes, and stays so (overrides).
  for r in select * from (values
    ('Q109010', 'Solna'), ('Q483906', 'Råde'), ('Q485253', 'Stord'), ('Q488948', 'Sola'), ('Q932699', 'San Miguelito'), ('Q858120', 'Caaguazú'), ('Q845307', 'Tlalnepantla de Baz'), ('Q986398', 'Darıca'), ('Q5328550', 'East Hants'), ('Q3247140', 'Liverpool')
  ) x(qid, name) loop
    perform public.note_edit('edit_entity', e.id, null, r.name, 'Name', jsonb_build_object('fields', jsonb_build_object('name', e.canonical_name), 'overrides', e.overrides))
      from public.entities e where e.source = 'wikidata' and e.natural_key = r.qid and e.entity_type_id = v_type and e.canonical_name <> r.name;
    insert into public.entity_aliases (entity_id, alias, source)
      select id, canonical_name, 'pinpoint' from public.entities where source = 'wikidata' and natural_key = r.qid on conflict do nothing;
    update public.entities e set canonical_name = r.name, slug = public.slugify(r.name), overrides = e.overrides || jsonb_build_object('name', e.canonical_name)
      where e.source = 'wikidata' and e.natural_key = r.qid and e.entity_type_id = v_type and e.canonical_name <> r.name;
  end loop;
end $$;
