-- A thing made for a list that is not live yet. Search skips it and only the back-end shows it.
-- On its own, because Postgres cannot use a new enum value in the transaction that adds it.
alter type public.entity_status add value if not exists 'draft';
