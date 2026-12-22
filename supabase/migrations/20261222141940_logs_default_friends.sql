-- Alex 22 Dec 2026: a new log is visible to friends by default.
alter table public.logs alter column visibility set default 'friends';
