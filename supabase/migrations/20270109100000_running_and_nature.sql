-- Two themes Alex asked for (28 Dec 2026). Empty themes are shown nowhere, so nothing changes until their lists are live.
insert into public.themes (key, name, position) values ('running', 'Running', 10), ('nature', 'Nature', 11)
  on conflict (key) do nothing;
