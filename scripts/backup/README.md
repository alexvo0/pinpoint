# Copies of what people added

`copy` writes everything that only exists in our database: accounts, logs, own lists, follows, settings, and what was decided by hand in the back-end. `bring-back` puts it back. Which tables and why is in `tables.mts`; a test fails when a new table is in neither list there.

It reads by index and never the whole catalogue. Nothing to sign in with is copied: people sign in by Google or a link in an email.

A copy holds private logs. It goes straight into [age](https://age-encryption.org), locked with a public key, and only the private key opens it. Never write it to disk unlocked, never put it in an artifact of a GitHub run (this repository is public, so anybody could download it), and never run `bring-back` with `--person` in a workflow, whose log is public too.

```sh
npm run --silent backup -- copy | age -r "$PUBLIC_KEY" > copy.age
age -d -i key.txt copy.age | npm run --silent backup -- bring-back           # only shows what would come back
age -d -i key.txt copy.age | npm run --silent backup -- bring-back --apply
```

Without more it puts back rows that are gone and touches nothing else. It can't know why a row is gone, so what somebody deleted on purpose after the copy comes back too: narrow it down.

- `--person <username>`: only of this person
- `--table logs`: only this table, more than once if needed
- `--changed`: also put back rows that are still there but differ from the copy, for example after a migration emptied a column
- `--accounts`: also accounts that are gone. Somebody may have deleted theirs, so ask first

Not in it: the photo files themselves, lists waiting in the back-end, and the catalogue. Rows point at things by their id, so into a new, empty database the catalogue has to come back with the same ids first, from a `pg_dump`.
