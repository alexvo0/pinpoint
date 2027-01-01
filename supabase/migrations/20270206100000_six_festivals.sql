-- Six festivals came in first as theatres, because Theatres had them before the festival lists existed. So they had no
-- type of festival and no music, and the filters missed them. They become festivals and go off Theatres; nobody had
-- logged them (1 Jan 2027), and a log would stay with the thing. Each change is in the history with its undo.
do $$
declare f record; v_id bigint; v_name text; v_old jsonb; v_over jsonb; v_new jsonb; v_theatres bigint; v_done bigint[] := '{}';
begin
  select l.id into v_theatres from public.lists l where l.slug = 'theatres' and l.owner_id is null;
  for f in select * from (values
    ('Q694891', '{"festival_type": "Music", "music": ["Classical"], "usual_month": "July-August", "first_year": 1946}'::jsonb),
    ('Q365976', '{"festival_type": "Music", "music": ["Classical"], "first_year": 1957}'),
    ('Q1254059', '{"festival_type": "Music", "music": ["Classical"], "first_year": 1951}'),
    ('Q2026661', '{"festival_type": "Music", "music": ["Classical"], "first_year": 1964}'),
    ('Q798705', '{"festival_type": "Arts and theatre"}'),
    ('Q8961229', '{"festival_type": "Arts and theatre", "usual_month": "September", "first_year": 1981}')) x(key, facts)
  loop
    select e.id, e.canonical_name, e.overrides into v_id, v_name, v_over from public.entities e join public.entity_types t on t.id = e.entity_type_id
      where e.source = 'wikidata' and e.natural_key = f.key and e.status = 'active' and t.key = 'stadium' for update of e;
    continue when v_id is null;
    v_old := public.entity_fields(v_id);
    -- What is filled in already stays as it is.
    select '{"category": "festival"}'::jsonb || coalesce(jsonb_object_agg('a.' || k, v), '{}') into v_new from jsonb_each(f.facts) x(k, v) where not v_old ? ('a.' || k);
    perform public.note_edit('edit_entity', v_id, null, v_name, 'category, details of the festival', jsonb_build_object('overrides', v_over, 'fields',
      (select jsonb_object_agg(k, coalesce(v_old -> k, 'null')) from jsonb_object_keys(v_new) k)));
    -- The kind first: the types of music of a festival are not those of a club.
    perform public.write_entity_fields(v_id, '{"category": "festival"}');
    perform public.write_entity_fields(v_id, v_new - 'category');
    update public.list_members set excluded = true where list_id = v_theatres and entity_id = v_id and not excluded;
    if found then perform public.note_edit('list_remove', v_id, v_theatres, 'Theatres', v_name || ' taken off', null); end if;
    v_done := v_done || v_id;
  end loop;
  if v_done <> '{}' then perform public.refresh_members(v_done); end if;
end $$;
