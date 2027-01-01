import assert from "node:assert/strict";
import { test } from "node:test";
import { answersOf, filterLists, hasWords, settingNames, shownIn } from "../src/lib/admin-lists.ts";
import type { AdminListRow } from "../src/lib/admin-types.ts";

const row = (id: string, name: string, x: Partial<AdminListRow> = {}) => ({
  id, name, type: "stadium", under: "football", icon: null, hue: null, themes: ["sports"], people: false, live: true, review: "approved", by: null, followers: 0, made: "2026-12-01", things: 10,
  part_of: null, part_of_id: null, bigger: null, famous: false, quiet: false, popular: false, yours_first: false, picked: true, yearly: false, show_total: null, takes_missing: false, city: null, ...x,
}) as AdminListRow;
const ALL = [
  row("1", "Football venues", { things: 900 }), row("2", "NHL arenas", { under: "ice_hockey", part_of_id: "9", part_of: "Ice hockey venues" }), row("3", "Majors", { under: "running", part_of_id: "8", famous: true }),
  row("4", "Swedish Classic", { under: "running", quiet: true }), row("5", "Cafés in Zürich", { themes: ["food"], under: "restaurant", people: true, live: false }),
];
const ids = (l: AdminListRow[]) => l.map((x) => x.id).join("");
const NAMES = { themes: [{ key: "sports", name: "Sports" }, { key: "food", name: "Food" }, { key: "nature", name: "Nature" }], category: (k: string) => k };

test("where a list stands in Explore is one of four", () => {
  assert.deepEqual(ALL.map(shownIn), ["theme", "inside", "always", "badge", "theme"]);
});
test("filters add up, and words are found without accents", () => {
  assert.equal(ids(filterLists(ALL, { shown: "badge" }, "", "az")), "4");
  assert.equal(ids(filterLists(ALL, { theme: "sports", category: "running" }, "", "az")), "34");
  assert.equal(ids(filterLists(ALL, {}, "zurich cafes", "az")), "5");
  assert.equal(ids(filterLists(ALL, { theme: "food" }, "majors", "az")), "");
  assert.equal(ids(filterLists(ALL, {}, "", "most"))[0], "1");
  assert.ok(hasWords("Cafés in Zürich", " cafe  zur ")); assert.ok(hasWords("Golf", ""));
});
test("an answer says how many it leaves beside the other filters, and one that leaves none is not offered", () => {
  assert.deepEqual(answersOf(ALL, "theme", {}, "", NAMES).map((a) => [a.key, a.n]), [["sports", 4], ["food", 1]]);
  assert.deepEqual(answersOf(ALL, "shown", { category: "running" }, "", NAMES).map((a) => [a.key, a.n]), [["always", 1], ["badge", 1]]);
  assert.deepEqual(answersOf(ALL, "theme", { theme: "nature" }, "", NAMES).at(-1), { key: "nature", name: "Nature", n: 0 });
});
test("History names settings as the page does, each once", () => {
  assert.equal(settingNames("description, famous, quiet"), "Line about it, In Explore");
});
