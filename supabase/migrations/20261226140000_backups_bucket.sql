-- Where the nightly copies go (scripts/backup). Private and without any policy, so nobody reaches it through the app:
-- only the secret key does.
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
