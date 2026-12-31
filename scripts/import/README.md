# Catalogue imports

Builds lists from open data and loads them into Supabase.

| Name | What is on the list | Source |
| --- | --- | --- |
| `capitals` | Current capital of every country in the database | Wikidata, CC0 |
| `national-parks` | Everything Wikidata calls a national park that still exists | Wikidata, CC0 |
| `stadiums` | Grounds of the clubs in the men's top leagues listed in `catalogues/stadiums.mts` | Wikidata, CC0 |
| `race-tracks` | Tracks where cars or motorcycles race, in any series, including closed ones and every Formula 1 circuit | Wikidata, CC0, and [F1DB](https://github.com/f1db/f1db), CC BY 4.0 |
| `f1-circuits` | Those that have held a Formula 1 championship race | F1DB, CC BY 4.0 |
| `climbs`, `festivals`, `wonders`, `restaurants`, `modern-season`, `endurance-races`, `michelin-three-star`, `rail-journeys`, `london-museums`, `musicals`, `best-picture`, `booker-prize`, `womens-prize-fiction`, `pulitzer-fiction`, `international-booker` | Hand-picked lists | [Review sheet](https://claude.ai/artifact/V6XfrfKAuDsjaushdCvCBG), copied into `curated/` |
| `airports` | Large and medium airports with scheduled flights, and well-known closed ones | [OurAirports](https://ourairports.com/data/), public domain, and `curated/closed-airports.csv` |
| `airlines` | Passenger airlines that enough Wikipedias write about, ended ones marked closed | Wikidata, CC0, and `curated/closed-airlines.csv` |
| `plane-types` | Families of passenger planes, with their versions | `curated/plane-types.csv` |
| `karting-tracks` | Karting tracks worldwide | [Overture Maps](https://docs.overturemaps.org/attribution/) places and `curated/karting-extra.csv` |
| `museums-<city>`, `attractions-<city>` for `amsterdam`, `london`, `cape-town`, `brussels` | Top museums and attractions of a city, in the order of the sheet | [City lists sheet](https://claude.ai/artifact/6nwrasvSiS73V3Bu94wHBA), copied into `curated/` |
| `museums` | Museums all over the world that at least five Wikipedias write about, best known first. Nobody checked them by hand | Wikidata, CC0 |
| `cars` | Well-known car models, some with their generations | Wikidata, CC0, chosen in the [big lists sheet](https://claude.ai/artifact/KR1jSbyNC4CMuZYAKf5nRp), copied into `curated/` |
| `lego-sets` | Well-known LEGO sets | [Rebrickable](https://rebrickable.com/downloads/), free for any use, chosen in the same sheet |
| `mcdonalds` | McDonald's restaurants worldwide | [Overture Maps](https://docs.overturemaps.org/attribution/) places, CDLA-Permissive-2.0, Apache-2.0 and CC0 |

The theatres that a log of a musical can name are no list. `node scripts/import/theatres.mts` reads them from Wikidata (CC0), takes the city from Natural Earth (public domain) and writes the migration that adds them.

How well known the things on our long lists are, for the first minutes, comes from `node scripts/import/well-known.mts --apply` (Wikidata, CC0): in how many languages Wikipedia writes about each. The workflow "Well known" runs it each month.

To update a hand-picked list, edit the sheet, download that tab as CSV and replace the file in `curated/`. Only rows marked "Keep" are loaded.

F1DB may be used commercially if it is credited. The load stores the credit in `catalogues`, and the app has to show it with both race track lists. Do not switch to Jolpica or Ergast: they only allow non-commercial use.

LEGO box photos belong to the LEGO Group, so they are not used, and the credit says the LEGO Group is not involved.

McDonald's comes from Overture and not from OpenStreetMap, whose licence would require sharing our own branch data under the same terms. Do not mix the two. To update it, run `python scripts/import/overture/mcdonalds.py <release>` and then the build. The build compares the result with McDonald's own count per country in `review`: update `OWN_COUNTS` once a year. China has under a quarter of its branches, and many Asian and Arabic addresses are only in the local script.

Karting comes from Overture for the same reason as McDonald's: OpenStreetMap's licence would require sharing our data under the same terms. Run `python scripts/import/overture/karting.py <release>` and then the build. Overture has no indoor or outdoor field, so it is filled only where the name says it, and people suggest the rest. It misses some tracks, which go in `curated/karting-extra.csv`. Dozens of tracks of a chain have one name, so `curated/karting-names.csv` says what the chain calls each of them ("TeamSport Go Karting West London Acton"), and any other name in several towns gets its town behind it (`track-names.mts`; Alex, 31 Dec 2026). A name we replaced stays findable.

A closed airport, airline or track stays on its list with `attributes.closed`.

The four lists above need the migration `transport_karting`. A real load waits for it, and a dry run before it has run leaves them out.

## Running an import

```bash
npm run import -- build capitals          # download, writes built/capitals.json
npm run import -- load capitals           # rolled back at the end; only against a copy, never the live database
npm run import -- load capitals --apply   # keep the result
npm run import -- load all                # every list, in the right order
```

Read the `review` part of the built file before loading. It names what was left out and what looks doubtful. Behind a proxy, set `NODE_USE_ENV_PROXY=1` for the build.

`DATABASE_URL` needs a role that owns the tables, such as `postgres`. Never commit it.

The built files are committed, so what is loaded is what was reviewed. The "Load catalogues" workflow loads them into the live database:

- on a pull request nothing goes to the live database: "Try on a copy" loads the lists that changed, for real, into a throwaway Postgres with a copy of the catalogue (`scripts/db/catalogue-copy.mts`, made each week), after the new migrations, with the report in its log;
- when a built file changes on `main`: the real load of the lists that changed, after the migrations of the same merge;
- when started by hand on `main`: every list. Do this after changing the loader itself.

It needs the repository secret `DATABASE_URL`: Supabase's "Session pooler" address, because GitHub cannot reach the direct one. After loading, run `supabase/seed/list_themes.sql` if a list was added there.

## Places in a city

`built/city-links.json` says which places are inside which city, so that a log of the Johan Cruijff ArenA also counts for Amsterdam. `npm run import -- build city-links` works it out from the other built files and Wikidata; run it after rebuilding one of those. Every load applies the whole file and removes city edges that are no longer in it. The edge to the country stays.

- No link is better than a wrong one. Being near a city is never enough: our own town column has to name it, or Wikidata's chain of areas has to lead to it, in the same country and within 22 km of the centre (10 km for parks). Exceptions, both ways, are listed by hand in `city-links.mts`.
- The review notes name everything near a city that was not linked.
- A rail journey is linked to the cities where it starts and ends. An event on a race track follows the track.
- Single World Heritage sites and numbered parts are linked too, never a site that has parts.
- Musicals, films and books have no place, and climbs are never in a city. Jerusalem is left out, because two countries on the list claim it.

`built/mcdonalds-cities.json` does the same for McDonald's, and holds the cities it needs. A capital that is loaded already is left as it is; the others are entities of type `city` on no list. `npm run import -- build mcdonalds-cities` looks up every city named in an address on Wikidata; run it after rebuilding `mcdonalds`. It takes about 40 minutes and goes on where it stopped (answers are kept in `overture/city-names/`, not committed; delete that folder for fresh ones). A restaurant whose address names no city within 22 km keeps only its country, and is counted in `review`.

## Names people know

McDonald's at an airport or a big station, and those with a street in another script, get a name people know: "Arlanda Airport", "Central Station", "Near Ōtsuka Station" (Alex, 28 Dec 2026). `npm run import -- build mcdonalds-names` works them out from our airports and the stations on Wikidata and writes `built/mcdonalds-names.json`; the build of `mcdonalds` puts them in `attributes.known`, and the app shows the address behind the city. All others get what McDonald's itself calls them in its restaurant finder, "Liverpool Street" for Unit 25 The Concourse (`branch-names.mts`; Alex, 31 Dec 2026). The finder comes from [All the Places](https://www.alltheplaces.xyz/) (CC0, each week), kept in `overture/finder/`; delete that folder for fresh files. It has only streets for the United States, Germany, Austria and Poland, and nothing for China, so the street stays there. Never fill these names from OpenStreetMap. So the order is `mcdonalds`, `mcdonalds-cities`, `mcdonalds-names`, `mcdonalds` again.

A merge never loads the lists named in `at-night.txt`, because thousands of rows at once make the app slow. Start the workflow "Load catalogues" at night with their names instead (`mcdonalds karting-tracks`).

`mcdonalds-names` is no list: a load accepts the name, because the workflow gives every built file that changed, and does nothing with it. That last build also writes `src/lib/left-out/mcdonalds.json`: branches our source has but we left out as uncertain. "Add a McDonald's" offers them under "Not on the list yet".

## What a load does

- Goes in small steps (`Steps` in `load.mts`), each a transaction of its own with the closure and the list places of what it touched, and rests after each for as long as it took. A step is a few hundred things, larger while that is quick, and one of more than 30 seconds is stopped. The app shares a small machine with it: a load of 41,793 restaurants in one transaction needed 183 MB of its memory and made the app fail for five minutes (28 Dec 2026); in steps it needs 25 MB.
- One that stops halfway keeps what it did. Run it again: what is there already doesn't change.
- Rows that may be one thing (merged, the same Wikidata id) are always in the same step, because its rank and countries follow from all of them.
- Matches on `(source, natural_key)`: the Wikidata id, or the import key of a hand-picked entry or of a circuit that is not on Wikidata. A country or World Heritage site with the same id in `attributes.wikidata` is reused, not copied, and keeps its own name and geography. If several carry the id, the country wins, then the whole site, then its first part.
- Never matches on names. Similar names close together are printed as `possibleDuplicates` for a person to check.
- Never creates catalogues, entity types or themes. They must exist first, with the keys that the scripts name.
- Links a thing in a territory, such as Hong Kong, to the territory as it would to a country. A territory alone does not get a thing loaded onto a list that leaves out unknown countries.
- Leaves out anything whose country is not in the database, and prints it as `skipped`. Race tracks and the hand-picked lists keep such things without a country, printed as `withoutCountry`.
- Reuses the World Heritage site for a wonder marked "Same place", and stops if that site is missing.
- Keeps entities that have gone from the source on the list and prints them as `stale`. `--remove-stale` takes them off the list. The entities and their logs always stay.

One year's race is not an entity. A log is about the track, and the series, date and stand are fields of the log. A recurring event on a hand-picked list, such as 24 Hours of Le Mans, is an entity, and a log of it also counts for its track. Load `race-tracks` before `endurance-races` and `modern-season`.

The four book prizes share one file, `prize-books.csv`. A book that won two is one entity on both lists. For films and books, `attributes.year` is the year of the award, because the app sorts by it.

A rail journey counts for the countries where it starts and ends, not for those it passes through.

`museums` works out itself which museum is in which city (`cityOf`) and adds the cities that the app doesn't have yet (`newCities`), so `build city-links` leaves it alone. A museum on one of the hand-picked lists stays described as it is there: build `museums` again after changing a city list.

The city lists share things with each other, with `london-museums` (retired as a list on 26 Dec 2026, still loaded for its museums) and with the stadiums. Such a thing is one entity and is described as on the first of those lists; only its place on the list is new. "whs 1349" as import key is the World Heritage site with that number. After changing `london-museums`, build the London lists again, and build the museums of a city before its attractions. Everything on a city list counts for that city, however far out (Cape Point), except what stands in `NOT_IN_CITY`.

Something that has closed stays on its list. The columns "Closed since" and "Reopens" take a date, a month and year, "Year 2018" or "Date unknown", and become `attributes.closed` and `attributes.reopens`.

A restaurant on both 50 Best and Michelin is one entity, described as in `restaurants.csv`. The Tower of London and the Semmering Railway reuse their World Heritage site.

Parks inside a World Heritage site get no edge to it. Those pairs are in the review notes until there is an edge kind for them.

## A new list, or a new version of one

New content is looked at in the back-end (`/admin`, To review), not in a sheet and not in a merge.

1. A builder writes `scripts/import/waiting/<name>.json` (format: `waiting/types.mts`; examples: `theatres.mts`, and `venues.mts`, which makes the lists of concert, football, rugby and other venues in one go). It asks as little as possible: a few questions about the whole list, and groups with a reason to look at them. Everything without a remark is on the list. A new list says under `check` how it does on the rules for content (`ContentCheck`; example: `six.mts`): part of what, always in Explore, picked by whom, how often it changes, whether people can add one. Without it the hand-in refuses it; a catalogue needs none. A list of the best in one city names that city there (`city`, its Wikidata id; example: `cities.mts`), so it stands on top of Nearby and is no part of a catalogue.
2. Commit that file on a branch and push it. The workflow "Hand in lists to review" puts it in the database, in tables of its own (`list_drafts`, `list_draft_things`, `list_draft_pairs`), where only an admin sees it. Don't merge the file.
3. An admin answers and taps "Put live". That goes a few hundred things at a time; Undo on the same page takes it all back, except what somebody logged or merged since. That works for a week; then what only undo needed goes the next time a list is handed in, to save room.

A later version under the same `key` (or with `list`, the slug of a list that was not made this way) comes in as an update with only what is new, changed or gone. Edits by hand stay unless an admin picks the new value. Handing in an unchanged file does nothing.

A few things to put right on a list that is live (a name nobody uses, a museum that closed) come in as `fixes: true` with `list`: only those things are looked at, nothing counts as gone, the old name stays as another name, and what an admin says yes to is kept like an edit by hand. See `waiting/city-fixes.mts`.

## Pictures

`pictures/pictures.json` names the picture of each thing that has one, with its credit. A photo is either a file in `pictures/files` or a `download` address on Wikimedia, which the load fetches, turns into one webp of at most 1280 pixels wide and uploads; the repository holds no copy. `focus` is the point the crop keeps. A photo already loaded from the same page is not fetched again. Country shapes come from Natural Earth 1:50m, simplified; countries that end up as specks or a few corners are left out and keep the category icon.

```bash
npm run pictures              # checks everything and rolls back; only against a copy, never the live database
npm run pictures -- --apply   # uploads the photos and keeps the rows
```

Besides `DATABASE_URL`, `--apply` needs `SUPABASE_URL` and `SUPABASE_SECRET_KEY` for the photos. Without them it loads the shapes and outlines and says which photos it left out. The "Load pictures" workflow does the real load on `main`; a pull request is tried on a copy. Loading again replaces a thing's picture. It never removes one, only files of a photo in a size that it no longer has (at most 25 at once; the dry run names them).

Add only photos that are public domain, CC BY or CC BY-SA, and only for things on short, well-known lists or that someone logged.

## Tests

`npm test` runs without a database. To run the loader tests too, set `TEST_DATABASE_URL` to a local Postgres with PostGIS. They create and drop a database called `import_test`.
