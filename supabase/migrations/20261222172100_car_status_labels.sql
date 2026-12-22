-- Cars are driven, not visited.
update public.entity_types set status_labels = '{"logged": "Driven", "wishlisted": "Want to drive"}'::jsonb where key = 'car';
update public.entity_types set status_labels = '{"logged": "Done", "wishlisted": "Want to do"}'::jsonb where key = 'rail_journey';
