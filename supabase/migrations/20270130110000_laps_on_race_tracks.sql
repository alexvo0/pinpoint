-- A race track asks the best lap as well, of who drove there (Alex, 31 Dec 2026). The app leaves the question out for everybody else.
insert into public.entity_type_log_fields (entity_type_id, field_key, placement, position)
select id, 'lap_time', 'first', 4 from public.entity_types where key = 'race_track' on conflict do nothing;
update public.log_field_defs set description = 'Karting tracks, and race tracks for who drove there. Typed in boxes, kept as "0:45.312" in logs.fields.lap_time.' where key = 'lap_time';
update public.log_field_defs set description = 'Runs and other races. Asked by their lists, not by every event. Typed in boxes, kept as "3:58:20" in logs.fields.finish_time.' where key = 'finish_time';
