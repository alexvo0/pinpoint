-- A thing somebody added to a list that is public: everyone sees it there, but search leaves it out until
-- Pinpoint checked it. On its own, because a new value cannot be used in the transaction that adds it.
alter type public.entity_status add value if not exists 'unchecked';
