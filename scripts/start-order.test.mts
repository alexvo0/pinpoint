import assert from "node:assert/strict";
import { test } from "node:test";
import { sizeText } from "../src/lib/explore.ts";
import { firstLists, placedAfter } from "../src/lib/start-order.ts";

const row = (id: string, category: string, placed = true) => ({ id, category, placed });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).join(" ");

test("one list per category first, in the order of the back-end", () => {
  const sports = [row("football", "football"), row("grounds", "football"), row("f1", "racing"), row("climbs", "cycling"), row("sportives", "cycling"), row("runs", "running"), row("tennis", "tennis"), row("ski", "skiing"), row("golf", "golf")];
  assert.equal(ids(firstLists(sports)), "football f1 climbs runs tennis ski");
});

test("too few categories: the next best, and what has no place comes last", () => {
  assert.equal(ids(firstLists([row("films", "film"), row("oscars", "film"), row("bond", "film"), row("series", "series"), row("new", "opera", false)])), "films series oscars bond new");
  assert.equal(ids(firstLists([row("a", "x", false), row("b", "x", false), row("c", "y", false)], 2)), "a c");
});

test("dragging keeps what was never looked at without a place", () => {
  const rows = [row("a", "x"), row("b", "y"), row("c", "z", false), row("d", "z", false)];
  assert.deepEqual(placedAfter(rows, 1, 0), ["b", "a"]);
  assert.deepEqual(placedAfter(rows, 3, 1), ["a", "d", "b"]);
  assert.deepEqual(placedAfter(rows, 0, 2), ["b", "c", "a"]);
});

test("a small line only when a list can be finished, or for where it is", () => {
  const list = (name: string, total: number, categoryKey: string, more = {}) => ({ name, total, categoryKey, ...more });
  assert.equal(sizeText(list("Football venues", 4604, "stadium", { catalogue: true })), null);
  assert.equal(sizeText(list("Series", 100, "series", { catalogue: true })), null);
  assert.equal(sizeText(list("World Heritage", 1275, "whs")), null);
  assert.equal(sizeText(list("James Bond films", 25, "film")), "25 films");
  assert.equal(sizeText(list("F1 circuits", 78, "race_track")), "78 circuits");
  assert.equal(sizeText(list("Tennis tournaments", 92, "event", { under: "tennis_tournament" })), "92 tournaments");
  assert.equal(sizeText(list("World Marathon Majors", 8, "event", { under: "running", word: "finished" })), "8 runs");
  assert.equal(sizeText(list("Museums", 6710, "museum", { catalogue: true }), "Amsterdam"), "In Amsterdam");
  assert.equal(sizeText(list("Countries", 197, "country"), "Worldwide"), "Worldwide");
});
