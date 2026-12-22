-- Alex 22 Dec 2026: stars also for films and books.
update public.log_field_defs
  set description = 'Stars 0.5 to 5 in half steps, stored 1 to 10, shown with a word. Only restaurants, towns, climbs, films and books.'
  where key = 'rating';
