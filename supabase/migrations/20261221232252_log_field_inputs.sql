-- New input kinds for the log fields register (photos, LEGO progress).
-- Separate migration: a new enum value can't be used in the transaction that adds it.
alter type public.log_field_input add value if not exists 'photos';
alter type public.log_field_input add value if not exists 'progress';
