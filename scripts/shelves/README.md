# Lists that are mostly in files

Of the 41,800 McDonald's 54 were ever logged, and together they took a quarter of the database. So the things of a very long list
that nobody did anything with stand in small files in the public bucket `shelves`. The rest stays in the database: what anybody
logged, saved or put on a list, what is on another list, what was changed by hand, what has another name, a photo, a rank or a pair in
Doubles (`shelf_ready()` works it out, also for tables that come later). People see one list, one map and one search.

## How it works

- `src/lib/shelf/ask.ts` stands between the app and the database (`withShelves` in `src/lib/supabase`). A question about such a
  list goes to `with_shelf()`, which gives the usual answer over what is in the database and what is needed to put the files in
  between; `answers.ts` does that per question. Counts per list and per place in the database are always whole (`part_sizes`).
- As soon as somebody signed in does something with a thing that is only in a file, `off_shelf()` first puts it back in the database,
  with the id it always had. The row comes out of the file with a signature (`shelf_mark()`), so nobody can make one up.
- The browser asks about these lists by way of `/places/of-list/`, because only the server has the files (`askList()`).
- `same.test.mts` asks every question before and after a list moves and expects the same answer.

A new question about a list, or through everything, that has to know what is in the files goes into `OF_LIST` or `OF_ALL`, into
`with_shelf()` and into `answers.ts`. A function that writes to a thing works by itself when the name of its argument is in `NAMES`.

## The files

| File | What |
|---|---|
| `<list>/<release>/head.json.gz` | places, kinds and spelling |
| `<list>/<release>/0.json.gz` ... | the things, 10,000 each: name, spot, details |
| `<list>/<release>/back/...` | the rows that go back into the database, with their signatures |

A server reads the first two kinds once and keeps them. A release never changes; the one before stays for who still reads it.

## Putting a list in files

Start the workflow "Lists in files" by hand, always at night and never beside a load:

1. `make mcdonalds`. Makes the files. Nothing leaves the database yet.
2. Wait ten minutes, so that every server knows them, and look at the list.
3. `away mcdonalds`. Takes the rows out, 500 at a time with a rest after each. Then "Tidy the database" gives the room back.

`back mcdonalds` undoes it: about ten minutes of work, twice that with the rests. Do that before going back to a version of the app from before.
Every Tuesday night `week` puts away what nobody uses any more and makes the files anew.

Only for a list of ours that everybody can see, of one kind, with thousands of things that have a spot. Not for a list that is complete or
that somebody picked, and not worth it under 5,000 things.

## Straight into the files

A new list of thousands (Starbucks, Alex, 31 Dec 2026) never has to fill the database. A small part of it comes in through To review, so
that the list is there and looked at. Once it is live, `add starbucks` puts the rest straight into the files, out of
`straight/starbucks.json.gz`, with a number, country, state and city, as if they had been in the database. Those we have already stay
as they are, so it can run again with a newer file: that only gives those in the files their newer name and details. At night too, and never beside a load.

## Loading and handing in

A load compares with the files (`beside.mts`): what didn't change stays there, another name or detail makes new files, and what moved or
left the source comes back into the database first. A hand-in brings back what it is about.

## What is different

- The back-end lists (`/admin/lists/...`, what is missing, Doubles) show only what is in the database. Its search finds the rest, and
  opening one there brings it back.
- A name typed on a list of somebody's own is not offered as "we have it now" when it is only in a file.
- When the files can't be read, a list like this says it isn't there right now; the search still finds what is in the database.
