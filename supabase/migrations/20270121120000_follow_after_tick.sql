-- After a first tick on a list you don't follow the app asks to follow it. A no holds for good, on every device.
alter table public.user_list_settings add column no_follow_ask boolean;
comment on column public.user_list_settings.no_follow_ask is 'Said no to following this list after a tick, so it is never asked again. The Follow button stays.';
grant insert (no_follow_ask), update (no_follow_ask) on public.user_list_settings to authenticated;
