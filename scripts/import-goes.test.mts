import assert from "node:assert/strict";
import { test } from "node:test";
import { bestRow, comesClose, goesTo, isRanked, kindOfNames, plainTopic, recognise, sortOut, yearsOf, type OurList } from "../src/lib/import-goes.ts";
import { fullTitles, spelled } from "../src/lib/short-names.ts";
import { fitOf, type NameMatch } from "../src/lib/own-lists.ts";
import type { NameRow } from "../src/lib/name-files.ts";

// What each name is on Pinpoint, looked up on 29 Dec 2026: kind:the lists it is on.
const IS = `Hamilton=musical:303,city:403,city:403|Wicked=musical:303|Hadestown=musical:303|Lion King=film:|Cabaret=musical:303|Hamlet=film:|Six=musical:303|Rijksmuseum=museum:384|Louvre=museum:384|Tate Modern=museum:384|Prado=museum:384|MoMA=museum:384|Van Gogh Museum=museum:384|Uffizi=museum:384|Kunsthal=museum:384|Foam=museum:384|Lisbon=city:403,city:403|Paris=city:403,city:403,artist:406|Rome=city:403,city:403|Cape Town=city:403|Kyoto=city:403|New York=city:403,state:|Porto=city:403|Marrakech=city:403|Highland Park=city:403|Kingfisher=city:403|Osprey=stadium:|Zandvoort=race_track:301+307|Spa-Francorchamps=race_track:301+307|Nürburgring=race_track:301+307|Assen=city:403|Silverstone=race_track:301+307|Monza=race_track:301+307,city:403,karting_track:|Zolder=race_track:301+307|Carcassonne=city:403|Borough Market=wonder:|Sky Garden=wonder:|Wembley Stadium=wonder:|British Museum=museum:384|Hyde Park=city:403,wonder:|Coldplay=artist:406|Radiohead=artist:406|The National=artist:406,stadium:|Taylor Swift=artist:406|Arctic Monkeys=artist:406|Spinvis=artist:406|Froukje=artist:406`;
const on = new Map<string, string[]>();
const KNOWN = new Map(IS.split("|").map((x) => { const [name, all] = x.split("="); return [name, all.split(",").map((k, i) => { const [type, lists] = k.split(":"), id = `${name}/${i}`; on.set(id, lists.split("+")); return { id, name, type, country: null }; })]; }));
const match = (name: string): NameMatch => ({ name, exact: KNOWN.get(name) ?? null, like: name === "Lion King" ? [{ id: "tlk", name: "The Lion King", type: "musical", country: null }] : null });
on.set("tlk", ["303"]);
const list = (id: string, name: string, type: string, more: Partial<OurList>): OurList => ({ id, name, slug: name, type, n: 0, size: 0, ...more });
const LISTS = [list("303", "Musicals", "musical", { all: true, takes: true }), list("384", "Museums", "museum", { all: true, takes: true }), list("307", "Race tracks", "race_track", { all: true, takes: true }), list("301", "F1 circuits", "race_track", {}),
  list("406", "Concerts", "artist", { all: true, takes: true }), list("403", "Cities", "city", { all: true })];

/** The list a file goes to, or "own". */
function goes(name: string, names: string[], heads: string[] = []) {
  const rows = names.map(match), types = recognise({ names: [name], heads, ranked: false }, rows);
  if (!types) return "own";
  const { sure } = sortOut(rows, fitOf(rows, types, null)), ids = [...sure.values()].map((x) => x.id);
  return goesTo(LISTS.map((l) => ({ ...l, n: ids.filter((i) => on.get(i)?.includes(l.id)).length })), types, names.length)?.list.name ?? "own";
}

// The ten files of Alex's question (29 Dec 2026), as they were promised.
const TEN: [string, string, string][] = [
  ["Theatre log", "Musicals", "Hamilton,Wicked,Hadestown,Lion King,Soldaat van Oranje,Waitress,Cabaret,Hamlet,The Lehman Trilogy,Six"],
  ["Sheet1", "Museums", "Rijksmuseum,Louvre,Tate Modern,Prado,MoMA,Van Gogh Museum,Uffizi,Kunsthal,Foam,Stedelijk"],
  ["Trips", "own", "Lisbon,Paris,Rome,Cape Town,Kyoto,New York,Porto,Marrakech,Bali,Texel"],
  ["Whiskies", "own", "Lagavulin 16,Talisker 10,Ardbeg,Oban 14,Macallan 12,Laphroaig,Highland Park,Bowmore"],
  ["Birds 2025", "own", "Kingfisher,Blue tit,Robin,Grey heron,Barn owl,Puffin,Common tern,Osprey"],
  ["Tracks driven", "Race tracks", "Zandvoort,Spa-Francorchamps,Nürburgring,Assen,Silverstone,Monza,Zolder"],
  ["Games night", "own", "Catan,Ticket to Ride,Azul,Wingspan,Monopoly,Risk,Carcassonne,Chess"],
  ["London May 2024", "own", "Tate Modern,Hadestown,Dishoom,Borough Market,Sky Garden,Wembley Stadium,British Museum,Hyde Park"],
  ["Goals 2026", "own", "Amsterdam Marathon,Learn to surf,Read 20 books,Berlin Marathon,Paris,Climb Mont Ventoux,Paint the hallway"],
  ["Gigs", "Concerts", "Coldplay,Radiohead,The National,Taylor Swift,Fred again..,Arctic Monkeys,Spinvis,Froukje"],
];
for (const [name, to, names] of TEN) test(`"${name}" goes to ${to === "own" ? "a list of their own" : to}`, () => assert.equal(goes(name, names.split(",")), to));

test("a pick of the best and a numbered file stay their own", () => {
  assert.equal(goes("Top 10 musicals", ["Hamilton", "Wicked", "Six"]), "own");
  assert.equal(goes("Favourite museums", ["Prado", "Foam", "MoMA"]), "own");
  assert.equal(isRanked([["Rank", "Name"], ["1", "Six"], ["2", "Wicked"]], true), true);
  const long = [["#", "Name"], ...Array.from({ length: 40 }, (_, i) => [String(i + 1), "x"])];
  assert.equal(isRanked(long, true), false);
  assert.equal(isRanked(long.slice(0, 12), true), true);
});

test("what it is called is not believed when the names say something else, or when it says two things", () => {
  assert.equal(goes("Shows", ["Coldplay", "Radiohead", "Spinvis", "Froukje"]), "own");
  assert.equal(goes("Museums and concerts", ["Prado", "Foam", "Coldplay", "Radiohead"]), "own");
  assert.equal(goes("Musicals", ["Waitress", "Soldaat van Oranje"]), "Musicals");
  assert.equal(goes("Sheet1", ["Waitress", "Spinvis"], ["Musical", "Date"]), "Musicals");
});

test("the headings of Letterboxd and Goodreads say what it is", () => {
  const rows = ["Dune", "Past Lives"].map(match);
  assert.deepEqual(recognise({ names: ["diary"], heads: ["Name", "Date", "Year", "Letterboxd URI", "Rating"], ranked: false }, rows), ["film"]);
  assert.deepEqual(recognise({ names: ["export"], heads: ["Title", "Author", "ISBN"], ranked: false }, rows), ["book"]);
});

test("a list that takes nothing new only when nearly all of it is there; venues go by their names", () => {
  const land = [list("2", "Countries", "country", { n: 9 })];
  assert.equal(goesTo(land, ["country", "territory"], 10)?.list.name, "Countries");
  assert.equal(goesTo(land, ["country", "territory"], 20), null);
  const venues = [list("1", "Theatres", "stadium", { all: true, takes: true, n: 2 }), list("3", "Concert venues", "stadium", { all: true, takes: true, n: 6 })];
  assert.equal(goesTo(venues, ["stadium"], 8)?.list.name, "Concert venues");
  assert.equal(goesTo(venues, ["stadium"], 20), null);
  const shows = goesTo([list("1", "Plays", "play", { all: true, takes: true, n: 2 }), list("2", "Musicals", "musical", { all: true, takes: true, n: 9 })], ["musical", "play"], 12);
  assert.deepEqual([shows?.list.name, shows?.also.map((l) => l.name)], ["Musicals", ["Plays"]]);
});

test("Are these the same? The likely ones are ticked, and Lion King is never asked", () => {
  const like = (name: string, ...all: string[]): NameMatch => ({ name, exact: null, like: all.map((n) => ({ id: n, name: n, type: "musical", country: null })) });
  const rows = [like("Les Mis", "Les Misérables"), like("Phantom", "The Phantom of the Opera"), like("Rocky", "The Rocky Horror Show"), match("Lion King"), like("Waitress", "Wait for me")];
  const got = sortOut(rows, fitOf(rows, ["musical", "play"], null));
  assert.deepEqual(got.near.map((n) => [n.name, n.options[0].name, n.on]), [["Les Mis", "Les Misérables", true], ["Phantom", "The Phantom of the Opera", true], ["Rocky", "The Rocky Horror Show", false]]);
  assert.equal(got.sure.get("Lion King")?.name, "The Lion King");
  assert.deepEqual(got.fresh, ["Waitress"]);
});

test("a film out of the name files: by its year, else far the best known, else we ask", () => {
  const dune = [[1, "Dune", "David Lynch", 1984, 1, 40, "a"], [2, "Dune", "Denis Villeneuve", 2021, 1, 60, "b"]] as NameRow[];
  assert.equal(bestRow(dune, 1984)?.[0], 1);
  assert.equal(bestRow(dune), null);
  assert.equal(bestRow([dune[0], [3, "Dune", null, 1999, 1, 2, "c"]])?.[0], 1);
  const got = sortOut([match("Dune")], { sort: ["film"], country: null, mostly: null }, new Map([["Dune", dune]]));
  assert.deepEqual(got.near[0].options.map((o) => o.line), ["Denis Villeneuve, 2021", "David Lynch, 1984"]);
  assert.deepEqual([...yearsOf([["Date", "Name", "Year"], ["2024-01-01", "Dune", "1984"]], true, 1)], [["Dune", 1984]]);
});

test("a name that says no more than what somebody saw", () => {
  for (const [name, topic] of [["Musicals I\u2019ve seen", "musicals"], ["my musicals", "musicals"], ["Museums visited", "museums"], ["Concerts", "concerts"], ["All the films I have watched", "films"], ["My top 10 musicals", null], ["Best museums", null]] as const) assert.equal(plainTopic(name), topic, name);
});

test("typed by themselves before and ours by now: ours, without a question", () => {
  const ours = { id: "9", name: "Waitress", type: "musical", country: null }, typed = { ...ours, id: "70", mine: true };
  const sorted = (exact: (typeof typed | typeof ours)[]) => { const r = sortOut([{ name: "Waitress", exact, like: null }], { sort: ["musical"], country: null, mostly: null }); return [r.sure.get("Waitress")?.id, r.near.length]; };
  assert.deepEqual(sorted([typed, ours]), ["9", 0]);
  assert.deepEqual(sorted([typed]), ["70", 0]);
  const mis = sortOut([{ name: "Les Mis", exact: [{ ...typed, name: "Les Mis" }], like: [{ ...ours, name: "Les Misérables" }] }], { sort: ["musical"], country: null, mostly: null });
  assert.deepEqual([mis.sure.size, mis.near[0]?.on], [0, true], "one of ours that comes close is asked, also when they typed it before");
});

test("a title that is written a little differently", () => {
  for (const [typed, name] of [["Play time", "Playtime"], ["Memories of murders", "Memories of Murder"], ["Project hail-Mary", "Project Hail Mary"]]) assert.equal(comesClose(typed, name), "same", typed);
  for (const [typed, name] of [["Anchorman 2", "Anchorman 2: The Legend Continues"], ["The left-hand girl", "Left-Handed Girl"], ["Oslo, 31 August", "Oslo, August 31st"]]) assert.equal(comesClose(typed, name), "like", typed);
  for (const [typed, name] of [["Rocky 2", "Rocky 3"], ["Heat", "Hearts"], ["Paris", "Paris, Texas"]]) assert.equal(comesClose(typed, name), null, typed);
});
test("a short name or a number leads to the full title", () => {
  const films: [number, string, number, number][] = [[1, "The Lord of the Rings: The Fellowship of the Ring", 2001, 97], [2, "The Lord of the Rings: The Return of the King", 2003, 93], [3, "The Godfather Part II", 1974, 86], [4, "Toy Story", 1995, 117], [5, "John Wick: Chapter 3 – Parabellum", 2019, 48], [6, "Terminator II", 1990, 9], [7, "Terminator 2: Judgment Day", 1991, 92], [8, "The Dark Knight", 2008, 107]];
  const rows = films.map(([id, name, year, pages]) => [id, name, null, year, 1, pages, ""] as unknown as NameRow);
  const sort = (name: string) => sortOut([{ name, exact: [], like: [] }], { sort: ["film"], country: null } as unknown as Parameters<typeof sortOut>[1], new Map(), new Map(), new Map([[name, rows.filter((r) => fullTitles(name, ["film"]).includes(r[1]) || comesClose(name, r[1])).sort((a, b) => b[5] - a[5])]]));
  for (const [typed, id] of [["LOTR 1", 1], ["Lord of the Rings 3", 2], ["LOTR return of the king", 2], ["Godfather 2", 3], ["Toy Story 1", 4], ["John Wick 3", 5], ["T2", 7], ["TDK", 8]] as const) assert.equal(sort(typed).sure.get(typed)?.id, `q${id}`, typed);
  // A little film of that very name is not picked without asking.
  assert.equal(sort("Terminator 2").near[0].options[0].id, "q7");
  for (const typed of ["LOTR", "LOTR 9", "HP", "Lord of the Flies"]) assert.deepEqual(fullTitles(typed, ["film"]), [], typed);
  assert.deepEqual(fullTitles("LOTR 1", ["book"]), ["The Fellowship of the Ring"]);
  assert.deepEqual(["lotr", "LOTR 2", "hp", "Paris"].map(spelled), ["lord of the rings", "The Lord of the Rings: The Two Towers", "hp", "Paris"]);
});

test("something little known by exactly that name gives way to what is meant", () => {
  const row = (qid: number, name: string, year: number, pages: number): NameRow => [qid, name, "", year, 1, pages, ""], fit = { sort: ["film"], country: null } as unknown as Parameters<typeof sortOut>[1];
  const pick = (typed: string, named: NameRow[], beside: NameRow[]) => sortOut([{ name: typed, exact: null, like: null }], fit, new Map([[typed, named]]), new Map(), new Map([[typed, beside]]));
  assert.equal(pick("Ladybird", [row(1, "The Ladybird", 1927, 2)], [row(2, "Lady Bird", 2017, 60)]).sure.get("Ladybird")?.id, "q2");
  // Equally known: asked. Well known by that name: nothing else is looked at.
  assert.equal(pick("Shall we dance", [row(1, "Shall We Dance", 1937, 18)], [row(2, "Shall We Dance?", 2004, 24)]).near.length, 1);
  assert.equal(pick("Ladybird", [row(1, "The Ladybird", 1927, 40)], [row(2, "Lady Bird", 2017, 90)]).sure.get("Ladybird")?.id, "q1");
});
test("the names tell what a list is of, when nearly all are of one kind", () => {
  const files = (kinds: number[]) => Object.fromEntries(kinds.map((k, i) => [`n${i}`, [[i, `n${i}`, null, null, k, 9, ""] as NameRow]])), names = Array.from({ length: 10 }, (_, i) => `n${i}`);
  assert.ok(kindOfNames(names, files([1, 1, 1, 1, 1, 1, 1, 1]))?.includes("film"));
  assert.equal(kindOfNames(names, files([1, 1, 1, 1, 2, 2, 2, 3])), null);
  assert.equal(kindOfNames(names, files([1, 1, 1])), null);
});
