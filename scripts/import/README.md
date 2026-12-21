# Catalogue imports

Builds lists from open data and loads them into Supabase.

| Name | What is on the list | Source |
| --- | --- | --- |
| `capitals` | Current capital of every country in the database | Wikidata, CC0 |
| `national-parks` | Everything Wikidata calls a national park that still exists | Wikidata, CC0 |
| `stadiums` | Grounds of the clubs in the men's top leagues listed in `catalogues/stadiums.mts` | Wikidata, CC0 |
| `f1-circuits` | Every circuit that has held a Formula 1 championship race | [F1DB](https://github.com/f1db/f1db), CC BY 4.0 |
| `f1-grands-prix` | Every championship race that has been run since 1950, each under its circuit and season. Load `f1-circuits` first | F1DB, CC BY 4.0 |
| `climbs`, `festivals`, `wonders`, `restaurants` | Hand-picked lists | [Review sheet](https://claude.ai/artifact/V6XfrfKAuDsjaushdCvCBG), copied into `curated/` |

To update a hand-picked list, edit the sheet, download that tab as CSV and replace the file in `curated/`. Only rows marked "Keep" are loaded.

F1DB may be used commercially if it is credited. The load stores the credit in `catalogues`, and the app has to show it with both Formula 1 lists. Do not switch to Jolpica or Ergast: they only allow non-commercial use.

## Running an import

```bash
npm run import -- build capitals          # download, writes .import/capitals.json
npm run import -- load capitals           # dry run against DATABASE_URL, rolled back
npm run import -- load capitals --apply   # keep the result
```

Read the `review` part of the built file before loading. It names what was left out and what looks doubtful. Behind a proxy, set `NODE_USE_ENV_PROXY=1` for the build.

`DATABASE_URL` needs a role that owns the tables, such as `postgres`. Never commit it.

## What a load does

- Runs in one transaction, ending with the closure, the list places and one progress recompute per affected person.
- Matches on `(source, natural_key)`: the Wikidata id, or the import key of a hand-picked or Formula 1 entry. A country or World Heritage site with the same id in `attributes.wikidata` is reused, not copied, and keeps its own name and geography.
- Never matches on names. Similar names close together are printed as `possibleDuplicates` for a person to check.
- Never creates catalogues, entity types or topics. They must exist first, with the keys that the scripts name.
- Leaves out anything whose country is not in the database, and prints it as `skipped`. Hand-picked lists keep such things without a country, printed as `withoutCountry`.
- Reuses the World Heritage site for a wonder marked "Same place", and stops if that site is missing.
- Keeps entities that have gone from the source on the list and prints them as `stale`. `--remove-stale` takes them off the list. The entities and their logs always stay.

One log on a race counts for the race, its circuit and its country. Seasons are entities too, but on no list.

Parks inside a World Heritage site get no edge to it. Those pairs are in the review notes until there is an edge kind for them.

## Tests

`npm test` runs without a database. To run the loader tests too, set `TEST_DATABASE_URL` to a local Postgres with PostGIS. They create and drop a database called `import_test`.
