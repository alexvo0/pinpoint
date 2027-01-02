-- The parts below a list on Home are folded until somebody opens them (Alex, 2 Jan 2027), on every device of theirs.
alter table public.user_list_settings add column parts_open boolean not null default false;
comment on column public.user_list_settings.parts_open is 'On Home the parts below this list are unfolded.';
comment on column public.user_list_settings.parts_folded is 'Not used any more, see parts_open.';
