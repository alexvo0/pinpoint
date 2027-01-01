import assert from "node:assert/strict";
import { test } from "node:test";
import { guessColumns, rowsOf } from "../src/lib/bring-in.ts";
import { pastedNames, pastedTable } from "../src/lib/paste.ts";

/** What a pasted list becomes: name, stars out of 5, and what else was on the line. */
const read = (text: string) => { const t = pastedTable(text)!.table; return rowsOf(t.cells, guessColumns(t.cells)).map((r) => [r.name, r.rating ?? null]); };
const cells = (text: string) => pastedTable(text)!.table.cells;

// As friends of Alex pasted it (1 Jan 2027): the scores ended up in the titles.
const FILMS = `1. Memories of murders (8)
2. It was just an accident (7.5)
3. Sing sing (7.5)
4. Sorry, baby (7.5)
5. L’etranger (7)
6. Oslo, 31 August (7.5)
7. Crime 101 (7)
8. Anchorman 2 (5.5)
9. 12 angry men (7.5)
10. Ferris Bueller’s day off (7)
11. Three billboards outside Ebbing, Missouri (7)
12. LOTR 1 (6)
13. Paris, Texas (7)`;
test("a numbered list with a score behind each title", () => {
  const got = read(FILMS);
  assert.deepEqual(got.map(([n]) => n), ["Memories of murders", "It was just an accident", "Sing sing", "Sorry, baby", "L’etranger", "Oslo, 31 August", "Crime 101", "Anchorman 2", "12 angry men", "Ferris Bueller’s day off", "Three billboards outside Ebbing, Missouri", "LOTR 1", "Paris, Texas"]);
  assert.deepEqual(got.slice(0, 3).map(([, r]) => r), read("A (8)\nB (7.5)\nC (7.5)").map(([, r]) => r));
  assert.ok(got.every(([, r]) => r !== null));
  // Counted, but no ranking: the scores go up and down.
  assert.deepEqual(cells(FILMS)[0], ["Name", "Rating"]);
});
for (const [what, text] of Object.entries({
  "out of ten": "Dune 8/10\nHeat 9/10\nAlien 7/10", "after a dash": "- Dune - 8\n- Heat - 9\n- Alien - 7", "bare": "Dune 8\nHeat 9\nAlien 7", "in front": "8 - Dune\n9 - Heat\n7 - Alien",
})) test(`a score ${what}`, () => assert.deepEqual(read(text).map(([n]) => n), ["Dune", "Heat", "Alien"]));
test("stars, a year and a score in any order", () => {
  assert.deepEqual(cells("Dune (2021) 8/10\nHeat (1995) 9/10\nAlien 7/10"), [["Name", "Rating", "Year"], ["Dune", "8/10", "2021"], ["Heat", "9/10", "1995"], ["Alien", "7/10", ""]]);
  assert.deepEqual(read("Dune ★★★★\nHeat ★★★½").map(([n]) => n), ["Dune", "Heat"]);
});
test("a number that belongs to the name stays", () => {
  for (const names of [["Rocky 1", "Rocky 2", "Rocky 3"], ["Ocean’s 8", "District 9", "Apollo 13", "Heat"], ["1984", "1917", "300"]]) assert.deepEqual(pastedNames(names.join("\n")), names);
  assert.deepEqual(pastedNames("Dune 8\nHeat 9\nBlade Runner 2049 7.5\nDistrict 9 8"), ["Dune", "Heat", "Blade Runner 2049", "District 9"]);
});
test("ticks, dates and a heading", () => {
  assert.deepEqual(cells("☑ Rome\n☐ Paris\n☐ Oslo"), [["Name", "Done"], ["Rome", "yes"], ["Paris", "no"], ["Oslo", "no"]]);
  assert.deepEqual(cells("Hamilton, 3 May 2024\nWicked, 12/06/2023\nSix")[1], ["Hamilton", "3 May 2024"]);
  assert.equal(pastedTable("Films I saw:\nDune (8)\nHeat (9)")!.table.name, "Films I saw");
});
test("only names, and one line, is as it was", () => {
  assert.equal(pastedTable("Rome\nParis")!.extra, false);
  assert.equal(pastedTable("Paris, Texas"), null);
});
