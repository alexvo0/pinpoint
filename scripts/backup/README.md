# Copies of what people added

Every night the workflow "Nightly copy" saves everything that only exists in our database: accounts, logs, own lists, follows, settings, people's own photos, and what was decided by hand in the back-end. It goes in the private bucket `backups` at Supabase (Alex, 25 Dec 2026) and is removed after thirty days. Which tables and why is in `tables.mts`; a test fails when a new table is in neither list there.

- `rows/<moment>.gz`: every row, one per line
- `photos/<bucket>/`: one copy of each photo that is there now
- `gone/<day>/<bucket>/`: photos that somebody removed, from the day we noticed

It reads by index and never the whole catalogue. Nothing to sign in with is copied: people sign in by Google or a link in an email. The bucket has no policy, so only the secret key opens it.

## Bringing something back

On GitHub: Actions, "Bring logs back", Run workflow. Run it once as it is: it tries everything, shows how much would come back and undoes it. Then again with "Really put it back".

It puts back rows that are gone, and photo files the database names that are gone, and touches nothing else. It can't know why a row is gone, so what somebody deleted on purpose after the copy comes back too: choose a day and tables to narrow it down. "Also put back what was changed" is for a mistake that emptied or overwrote something. A deleted account stays deleted unless asked.

For one person, run it on a computer with the same three settings as the workflow, never in a workflow, because its log is public:

```sh
npm run --silent backup -- bring-back --person <username> [--day 2026-12-25] [--tables "logs log_photos"] [--apply]
```

## What it doesn't cover

- Losing the whole Supabase project: the copies go with it.
- The catalogue, which comes from the imports, and lists that wait in the back-end. Fields of the catalogue changed by hand are only in the history of edits.
- A mistake that nobody notices for thirty days.
