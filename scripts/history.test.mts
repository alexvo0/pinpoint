// The files Letterboxd, Goodreads, The StoryGraph and IMDb give, as short made-up ones with the headings of the real ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { appThings, columnsOf, parseTable, rowsOf, togetherByName } from "../src/lib/bring-in.ts";
import { historyOf } from "../src/lib/history.ts";
import { recognise, sameMaker, shorter, sortOut, toldOf, toldRow } from "../src/lib/import-goes.ts";
import type { NameRow } from "../src/lib/name-files.ts";

const read = (files: Record<string, string>) => historyOf(Object.entries(files).map(([path, text]) => ({ path, cells: parseTable(text) })))!;
const things = (t: ReturnType<typeof read>[number]) => Object.fromEntries(togetherByName(rowsOf(t.cells, columnsOf(t))).map((x) => [x.name, x]));
const on = (year: number, month: number, day: number) => ({ year, month, day });

const ZIP = {
  "letterboxd-sanne/diary.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
2024-03-02,Dune: Part Two,2024,https://boxd.it/1,4.5,,imax,2024-03-01
2020-02-10,Parasite,2019,https://boxd.it/2,4.5,,,2020-02-09
2024-05-10,Parasite,2019,https://boxd.it/3,5,Yes,,2024-05-09`,
  "letterboxd-sanne/reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2024-03-02,Dune: Part Two,2024,https://boxd.it/1,4.5,,"Loud, and <i>good</i>.

Go again",,2024-03-01`,
  "letterboxd-sanne/watched.csv": `Date,Name,Year,Letterboxd URI
2024-03-02,Dune: Part Two,2024,https://boxd.it/a
2019-01-01,Heat,1995,https://boxd.it/b
2019-01-01,Dune,1984,https://boxd.it/c
2021-10-01,Dune,2021,https://boxd.it/d`,
  "letterboxd-sanne/ratings.csv": `Date,Name,Year,Letterboxd URI,Rating
2024-03-02,Dune: Part Two,2024,https://boxd.it/a,4.5
2019-01-01,Heat,1995,https://boxd.it/b,4`,
  "letterboxd-sanne/watchlist.csv": `Date,Name,Year,Letterboxd URI
2024-03-02,Tenet,2020,https://boxd.it/e
2024-03-02,Heat,1995,https://boxd.it/b`,
  "letterboxd-sanne/deleted/diary.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
2024-03-02,Cats,2019,https://boxd.it/9,0.5,,,2024-03-01`,
  "letterboxd-sanne/likes/films.csv": `Date,Name,Year,Letterboxd URI
2024-03-02,Amelie,2001,https://boxd.it/8`,
  "letterboxd-sanne/profile.csv": `Date Joined,Username,Given Name
2019-01-01,sanne,Sanne`,
  "letterboxd-sanne/lists/best-of-2023.csv": `Letterboxd list export v7
Date,Name,Tags,URL,Description
2024-01-02,Best of 2023,,https://boxd.it/l,

Position,Name,Year,URL,Description
1,Oppenheimer,2023,https://boxd.it/x,
2,Past Lives,2023,https://boxd.it/y,`,
};

test("Letterboxd: all files are one, with the day it was seen, and the watchlist is still to come", () => {
  const [films, best, ...rest] = read(ZIP), got = things(films);
  assert.deepEqual([films.name, films.app, films.kind, best.name, rest.length], ["Films", "Letterboxd", "film", "Best of 2023", 0]);
  assert.deepEqual(Object.keys(got), ["Dune: Part Two", "Parasite", "Heat", "Dune (1984)", "Dune (2021)", "Tenet"]);
  assert.deepEqual(got["Dune: Part Two"].done.map((d) => [d.day, d.rating]), [[on(2024, 3, 1), 9]]);
  assert.equal(got["Dune: Part Two"].note, "Loud, and good. Go again");
  assert.deepEqual(got.Parasite.done.map((d) => [d.day, d.rating]), [[on(2020, 2, 9), 9], [on(2024, 5, 9), 10]]);
  // The day it was marked says nothing about when it was seen.
  assert.deepEqual(got.Heat.done.map((d) => [d.day, d.rating]), [[null, 8]]);
  assert.deepEqual(got.Tenet.done, []);
});
test("Letterboxd: one of the files by itself works too", () => {
  const one = (file: string) => things(read({ [file]: ZIP[`letterboxd-sanne/${file}` as keyof typeof ZIP] })[0]);
  assert.deepEqual(one("diary.csv").Parasite.done.length, 2);
  assert.deepEqual(one("watched.csv").Heat.done.map((d) => d.day), [null]);
  assert.deepEqual(one("watchlist.csv").Tenet.done, []);
});
test("Goodreads: the series and the shelf", () => {
  const [t] = read({ "goodreads_library_export.csv": `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
1,"Dune (Dune, #1)",Frank Herbert,"Herbert, Frank",,"=""0593099""","=""978""",5,4.28,Ace,Hardcover,658,2019,1965,2023/08/14,2023/07/01,,,read,Slow<br/>start,,,1,0
2,Beloved,Toni Morrison,"Morrison, Toni",,"=""""","=""""",0,3.98,V,P,324,2004,1987,,2024/02/02,to-read,to-read (#1),to-read,,,,0,0
3,Ulysses,James Joyce,"Joyce, James",,"=""""","=""""",0,3.7,V,P,700,2004,1922,,2024/02/02,did-not-finish,,did-not-finish,,,,0,0` }), got = things(t);
  assert.deepEqual([t.app, t.name, Object.keys(got)], ["Goodreads", "Books", ["Dune", "Beloved"]]);
  assert.deepEqual([got.Dune.done.map((d) => [d.day, d.rating]), got.Dune.note, got.Beloved.done], [[[on(2023, 8, 14), 10]], "Slow start", []]);
  assert.deepEqual(toldOf(t.cells).get("Dune"), { year: 1965, by: "Frank Herbert" });
});
test("The StoryGraph: read twice is two dates", () => {
  const [t] = read({ "x.csv": `Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Star Rating,Review,Tags,Owned?
Dune,"Frank Herbert, Somebody Else",,97,hardcover,read,2023/07/01,2023/08/14,"2023/08/01-2023/08/14, 2019/05/02",2,4.25,,,No
Beloved,Toni Morrison,,98,paperback,to-read,2023/07/02,,,0,,,,No` }), got = things(t);
  assert.deepEqual([got.Dune.done.map((d) => [d.day, d.rating]), got.Beloved.done], [[[on(2023, 8, 14), 8.5], [on(2019, 5, 2), null]], []]);
});
test("IMDb: films and series apart, without the day they were rated", () => {
  const all = read({ "ratings.csv": `Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors
tt1,9,2021-04-03,Heat,Heat,https://x,Movie,8.3,170,1995,Crime,7,1995-12-15,Michael Mann
tt2,10,2020-04-03,Breaking Bad,Breaking Bad,https://x,TV Series,9.5,45,2008,Drama,2,2008-01-20,
tt3,10,2020-04-03,Ozymandias,Ozymandias,https://x,TV Episode,10,45,2013,Drama,2,2013-09-15,Rian Johnson` });
  assert.deepEqual(all.map((t) => [t.name, Object.keys(things(t))]), [["Films", ["Heat"]], ["Series", ["Breaking Bad"]]]);
  assert.deepEqual(things(all[0]).Heat.done.map((d) => [d.day, d.rating]), [[null, 9]]);
});
test("any other file is left alone, and the kind is known without a look at the names", () => {
  assert.equal(historyOf([{ path: "a.csv", cells: parseTable("Name,Date\nHeat,2024-01-01") }]), null);
  assert.deepEqual(recognise({ names: ["Books"], heads: [], ranked: false, kind: "book" }, []), ["book"]);
});

const row = (qid: number, name: string, by: string | null, year: number | null, pages: number, kind = 1): NameRow => [qid, name, by, year, kind, pages, "m"];
test("which one it is: by who made it, then by its year, and else it is asked", () => {
  const films = [row(1, "Nosferatu", "F. W. Murnau", 1922, 60), row(2, "Nosferatu", "Robert Eggers", 2024, 30)];
  assert.deepEqual([toldRow(films, { year: 2024 }), toldRow(films, { year: 1979 })], [films[1], "ask"]);
  const books = [row(3, "The Gift", "Vladimir Nabokov", 1938, 40, 2), row(4, "The Gift", "Lewis Hyde", 1983, 3, 2)];
  assert.deepEqual([toldRow(books, { year: 2007, by: "Lewis Hyde" }), toldRow(books, { year: 1938, by: "Hafez" }), toldRow([], { year: 1 })], [books[1], "ask", null]);
  assert.ok(sameMaker("J.R.R. Tolkien", "John Ronald Reuel Tolkien") && sameMaker("Kurt Vonnegut Jr.", "Kurt Vonnegut") && !sameMaker("Stephen King", "Stephen Fry"));
  // One of ours with that name is no reason to take the wrong film.
  const ours = [{ name: "Nosferatu", exact: [{ id: "7", name: "Nosferatu", type: "film", country: null }], like: null }];
  const fit = { sort: ["film"], country: null } as unknown as Parameters<typeof sortOut>[1];
  assert.equal(sortOut(ours, fit, new Map([["Nosferatu", films]]), new Map(), new Map(), new Map([["Nosferatu", { year: 2024 }]])).sure.get("Nosferatu")?.row?.[0], 2);
});
test("a shorter way to write a long title", () => {
  assert.deepEqual(shorter("Atomic Habits: An Easy & Proven Way", { by: "James Clear" }), { name: "Atomic Habits", maker: true });
  assert.deepEqual(shorter("The Hobbit, or There and Back Again", { by: "J.R.R. Tolkien" }), { name: "The Hobbit", maker: true });
  assert.deepEqual([shorter("Dune (1984)", { year: 1984 }), shorter("Dune: Part Two", { year: 2024 }), shorter("Dune", { by: "x" })], [{ name: "Dune", maker: false }, null, null]);
  assert.deepEqual(shorter("Birdman or (The Unexpected Virtue of Ignorance)", { year: 2014 }), { name: "Birdman", maker: false });
});

test("a film seen twice keeps what they wrote both times", () => {
  const [films] = read({ "reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2020-02-10,Parasite,2019,https://boxd.it/2,4.5,,Wow,,2020-02-09
2024-05-10,Parasite,2019,https://boxd.it/3,5,Yes,Still wow,,2024-05-09
2024-05-10,Heat,1995,https://boxd.it/4,4,,,,2024-05-09` });
  assert.deepEqual(appThings(films).map((x) => [x.name, x.done.length, x.note]), [["Parasite", 2, "Wow\n\nStill wow"], ["Heat", 1, undefined]]);
});
