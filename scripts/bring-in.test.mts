import assert from "node:assert/strict";
import { test } from "node:test";
import { answersOf, dayOfNumber, guessColumns, parseTable, readDay, rowsOf, rowsOfGeo, scalesOf, togetherByName } from "../src/lib/bring-in.ts";

const read = (text: string) => { const cells = parseTable(text); return rowsOf(cells, guessColumns(cells)); };

test("a Google Maps list: quotes, an empty line, a spot in the link", () => {
  assert.deepEqual(read('\uFEFFTitle,Note,URL,Tags,Comment\r\n,,,,\r\n"Café ""De Zon"", Utrecht",Nice,https://www.google.com/maps/place/x/data=!4m2,,\r\nPin,,"https://www.google.com/maps/search/52.1,5.3",,\r\n'),
    [{ name: 'Café "De Zon", Utrecht', note: "Nice" }, { name: "Pin", place: { lat: 52.1, lng: 5.3 } }]);
});
test("a sheet without headings: the column with the words is the name", () => {
  assert.deepEqual(read("1;Stelvio;IT\n2;Gavia;IT\n"), [{ name: "Stelvio" }, { name: "Gavia" }]);
});
test("Dutch headings and spots with a decimal comma", () => {
  assert.deepEqual(read("Naam;Breedtegraad;Lengtegraad;Adres\nKiosk;52,37;4,88;Dam 1\n"), [{ name: "Kiosk", place: { lat: 52.37, lng: 4.88, address: "Dam 1" } }]);
});
test("one column of names", () => assert.deepEqual(read("Stelvio\nGavia"), [{ name: "Stelvio" }, { name: "Gavia" }]));
test("starred places: 0, 0 is no spot", () => {
  const f = (at: number[], name: string) => ({ geometry: { coordinates: at }, properties: { location: { name, country_code: "NL" } } });
  assert.deepEqual(rowsOfGeo({ features: [f([0, 0], "A"), f([4.9, 52.3], "B")] }), [{ name: "A" }, { name: "B", place: { lat: 52.3, lng: 4.9, country: "NL" } }]);
});

const NOW = new Date(2026, 11, 28);
const all = (text: string) => { const cells = parseTable(text), c = guessColumns(cells); return { c, rows: rowsOf(cells, c, NOW) }; };
test("whiskies: a date, a score out of ten and which are tried", () => {
  const { c, rows } = all("Whisky,Tasted on,Score,Status\nTalisker 10,2026-02-03,8,tried\nOban 14,2026-06-19,10,tried\nSpringbank 10,,,want\nArdbeg 10,,,tried\nLagavulin 16,,7,want\n");
  assert.deepEqual([c.name, c.date, c.stars, c.outOf, c.done], [0, 1, 2, 10, { at: 3, is: "tried" }]);
  assert.deepEqual(rows, [
    { name: "Talisker 10", done: { year: 2026, month: 2, day: 3 }, rating: 8 }, { name: "Oban 14", done: { year: 2026, month: 6, day: 19 }, rating: 10 },
    { name: "Springbank 10" }, { name: "Ardbeg 10", done: true }, { name: "Lagavulin 16" }]);
});
test("Goodreads: my own rating, 0 is none, the day it was read and not when it was added", () => {
  const { c, rows } = all("Book Id,Title,Author,My Rating,Average Rating,Year Published,Date Read,Date Added,Exclusive Shelf,Read Count\n1,Dune,Frank Herbert,5,4.2,1965,2024/03/02,2020/01/01,read,1\n2,Emma,Jane Austen,0,4.0,1815,,2021/01/01,to-read,0\n3,Ulysses,James Joyce,0,3.7,1922,,2021/01/01,read,1\n");
  assert.equal(c.name, 1);
  assert.deepEqual(rows, [{ name: "Dune", done: { year: 2024, month: 3, day: 2 }, rating: 10 }, { name: "Emma" }, { name: "Ulysses", done: true }]);
});
test("Letterboxd: half stars; the year is that of the film", () => {
  const { rows } = all("Date,Name,Year,Letterboxd URI,Rating\n2024-01-05,Jaws,1975,https://boxd.it/x,4.5\n2024-01-06,Heat,1995,https://boxd.it/y,3\n");
  assert.deepEqual(rows, [{ name: "Jaws", done: { year: 2024, month: 1, day: 5 }, rating: 9 }, { name: "Heat", done: { year: 2024, month: 1, day: 6 }, rating: 6 }]);
});
test("Dutch: a semicolon, a comma in the score, a cross for done", () => {
  const { rows } = all("Vogel;Gezien;Datum;Cijfer\nIjsvogel;x;3-2-2026;8,5\nWielewaal;;;\nBuizerd;x;14-5-2025;\n");
  assert.deepEqual(rows, [{ name: "Ijsvogel", done: { year: 2026, month: 2, day: 3 }, rating: 8.5 }, { name: "Wielewaal" }, { name: "Buizerd", done: { year: 2025, month: 5, day: 14 } }]);
});
test("3/4/2026 is asked, unless another line says it", () => {
  assert.equal(all("Name,Date\nA,3/4/2026\nB,5/6/2026\n").c.order, null);
  assert.equal(all("Name,Date\nA,3/4/2026\nB,5/26/2026\n").c.order, "mdy");
  assert.equal(all("Name,Date\nA,3/4/2026\nB,26/5/2026\n").c.order, "dmy");
  assert.equal(all("Name,Date\nA,4/4/2026\n").c.order, "dmy");
});
test("dates the way people write them", () => {
  const is = (t: string, d: unknown, o: "dmy" | "mdy" = "dmy") => assert.deepEqual(readDay(t, o), d, t);
  is("3 Feb 2026", { year: 2026, month: 2, day: 3 }); is("3rd of nothing", null); is("February 3rd, 2026", { year: 2026, month: 2, day: 3 }); is("Tue, 3 maart 2026", { year: 2026, month: 3, day: 3 });
  is("Feb 2026", { year: 2026, month: 2 }); is("2026-02", { year: 2026, month: 2 }); is("2019", { year: 2019 }); is("2026-02-03T10:00:00", { year: 2026, month: 2, day: 3 });
  is("3/4/26", { year: 2026, month: 3, day: 4 }, "mdy"); is("3.4.98", { year: 1998, month: 4, day: 3 }); is("31/2/2026", null); is("Ben Lomond 12", null); is("1998 Barolo", null);
  assert.equal(dayOfNumber(46056, false), "2026-02-03");
});
test("a date still to come is a plan, not a visit", () => {
  assert.deepEqual(all("Name,Date\nA,2027-01-01\nB,2026-12-28\n").rows, [{ name: "A" }, { name: "B", done: { year: 2026, month: 12, day: 28 } }]);
});
test("what a column of numbers can be out of, and what can say done", () => {
  const cells = parseTable("Name,Score,Points out of 10,Year,Country\nA,4,5,1990,FR\nB,3,2,1991,IT\nC,4,9,1992,FR\n");
  assert.deepEqual([scalesOf(cells, true, 1), scalesOf(cells, true, 2), scalesOf(cells, true, 3)], [[5, 10, 100], [10], []]);
  assert.deepEqual([answersOf(cells, true, 0), answersOf(cells, true, 4)], [[], ["FR", "IT"]]);
});
test("an address without a spot comes along, and one name on several lines is one thing", () => {
  assert.deepEqual(all("Name,Address\nKiosk,Dam 1\n").rows, [{ name: "Kiosk", address: "Dam 1" }]);
  assert.deepEqual(togetherByName(all("Name,Date\nA,2024\nB,\nA,2025-03-01\n").rows), [
    { name: "A", done: [{ day: { year: 2024 }, rating: null, venue: null, with: [] }, { day: { year: 2025, month: 3, day: 1 }, rating: null, venue: null, with: [] }] }, { name: "B", done: [] }]);
});
test("musicals: the theatre with its city, who came along under no heading, a year alone, twice the same", () => {
  const { c, rows } = all("Name,Date,City,Theathre,Rating (/10),\nBook of Mormon,2022-01-31,London,Prince of Wales Theatre,8,\"Noor, Bram\"\nHamilton,2021-10-13,London,Victoria Palace Theathre,9,Lena\nDear Evan Hansen,2022-05-17,London,Noël Coward Theatre,7,Alone\nSoldaat van Oranje,,\"Katwijk, NL\",TheaterHangaar,8,\nBilly Elliot,2013,London,Victoria Palace Theatre,,\nHamilton,2023-07-07,London,Victoria Palace Theathre,9,Lena\nWicked,2023-12-18,London,Apollo Victoria Theatre,7,\"Lena, Noor\"\n");
  assert.deepEqual([c.name, c.date, c.city, c.where, c.stars, c.outOf, c.with], [0, 1, 2, 3, 4, 10, 5]);
  assert.deepEqual(rows[0], { name: "Book of Mormon", done: { year: 2022, month: 1, day: 31 }, rating: 8, venue: { name: "Prince of Wales Theatre", city: "London" }, with: ["Noor", "Bram"] });
  assert.deepEqual([rows[2].with, rows[3].venue, rows[3].done, rows[4].done], [undefined, { name: "TheaterHangaar", city: "Katwijk" }, true, { year: 2013 }]);
  assert.deepEqual(togetherByName(rows).find((t) => t.name === "Hamilton")?.done.map((d) => [d.day?.year, d.with, d.venue?.name]), [[2021, ["Lena"], "Victoria Palace Theathre"], [2023, ["Lena"], "Victoria Palace Theathre"]]);
});
test("a list of theatres keeps them as the names", () => {
  const { c } = all("Theatre,City,Date\nLyric Theatre,London,2024-01-02\nCarré,Amsterdam,2024-02-02\nKiln Theatre,London,2024-03-02\n");
  assert.deepEqual([c.name, c.where], [0, -1]);
  assert.deepEqual([all("Show,Theatre,Date\nSix,Lyric Theatre,2024-01-02\nCats,Lyric Theatre,2024-02-02\n").c].map((x) => [x.name, x.where]), [[0, 1]]);
});
test("a last column with remarks or countries is not who came along", () => {
  assert.equal(all("Name,Date,\nA,2024-01-02,Great night out\nB,2024-01-03,Bit long\nC,2024-01-04,Lovely\nD,2024-01-05,Great night out\n").c.with, -1);
  assert.equal(all("Name,Date,\nA,2024-01-02,France\nB,2024-01-03,France\nC,2024-01-04,Italy\nD,2024-01-05,Italy\n").c.with, -1);
});
test("half points stay, out of five or a hundred they go to the nearest half", () => {
  const rates = (scores: string) => all(`Name,Score\n${scores.split(" ").map((s, i) => `${"ABCD"[i]},${s}`).join("\n")}\n`).rows.map((r) => r.rating);
  assert.deepEqual([rates("8.5/10 9,5/10 7/10".replace(",", ".")), rates("4.5/5 4.25/5 0.2/5"), rates("87/100 84/100")], [[8.5, 9.5, 7], [9, 8.5, 1], [8.5, 8.5]]);
});
test("none yet: dates and stars stay out, and the names come in open", () => {
  const cells = parseTable("Musical,Date,Score\nHamilton,2021-10-13,9.5\nWicked,2023-12-18,7.5\n"), c = guessColumns(cells);
  assert.deepEqual(rowsOf(cells, { ...c, done: "none" }, NOW), [{ name: "Hamilton" }, { name: "Wicked" }]);
});
test("a heading that only says what the names are", () => assert.deepEqual(read("Musical,Colour\nHamilton,red\nWicked,green\n"), [{ name: "Hamilton" }, { name: "Wicked" }]));
