# Places to find while somebody types

Cafés, yoga studios, cinemas and other places to visit in the cities of `cities.mts`, from [Overture Maps](https://docs.overturemaps.org/guides/places/).
They are only there to search in (`src/lib/known-places.ts`): one becomes a thing of ours when somebody puts it on a list.
So they stand in small files in the public bucket `places`, one per piece of the map, and never in the database.

| File | What it does |
|---|---|
| `cities.mts` | Which cities, and how far around them. Add a line for another one. |
| `pull.py` | Reads them from the newest release, about a minute. Leaves out what is closed and what Overture isn't sure of (under 0.7). |
| `build.mts` | Keeps what somebody visits, takes doubles together, makes the files. |
| `bucket.mts` | Saves them, the index last. The load before stays, older ones go. Stops when a third is suddenly gone. |

The workflow "Places" does this on the 3rd of each month and when something here changes on main. A pull request makes the files without saving them.
On your own computer:

    npm run -s places -- boxes > boxes.json
    pip install pyarrow && python scripts/places/pull.py boxes.json rows.jsonl
    npm run places -- build rows.jsonl files

Size on 25 December 2026: 770,000 places in 46 cities, 848 files, 25 MB. Opening Amsterdam reads 0.6 MB, London 3 MB.

Licences: CDLA-Permissive-2.0, Apache-2.0 (Foursquare) and CC0, [credit](https://docs.overturemaps.org/attribution/) shown below what is found.
Never mix them with OpenStreetMap in one file: that has a licence of its own.
