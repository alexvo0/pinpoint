set lock_timeout = '8s';
-- Searching a list by place ("Amsterdam") finds the places by name prefix first, then their things.
create index if not exists entities_name_key_prefix on public.entities (name_key text_pattern_ops);
