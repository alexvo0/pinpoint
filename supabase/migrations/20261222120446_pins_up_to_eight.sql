-- Alex 22 Dec 2026: up to eight pinned lists. A pinned finished list shows as a badge, others as a ring
-- (worked out from progress, so no pin kind is stored).
alter table public.user_list_settings drop constraint user_list_settings_pin_position_check;
alter table public.user_list_settings
  add constraint user_list_settings_pin_position_check check (pin_position between 1 and 8);
