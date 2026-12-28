# Names to find while somebody types

Artists, films, books, series and video games that we know by name only, from Wikidata (CC0). They are no things of ours: one
becomes a thing when somebody picks it. So they stand in files in the public bucket `names` and not in the database.

| File | What it does |
|---|---|
| `build.mts` | Puts the names in alphabetical order in files of 1,500, with an index that says with what each file begins. Signs each name. |
| `save.mts` | Saves them, the index last. The load before stays, older ones go. Stops when a third of a kind is suddenly gone. |

`../import/known-artists.mts` and `../import/known-titles.mts` fetch the names and call this; the workflows "Known artists" and
"Known titles" run them each month and when something here changes on main. The app searches with `src/lib/known-names.ts`.

The signature (`mark`) is made with `name_secret` in the database. `my_take_name()` checks it, so a thing only gets a name out of our
files. When that secret is ever replaced, run both workflows again.
