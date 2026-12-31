import assert from "node:assert/strict";
import { test } from "node:test";
import { detailGroups, shortLabel } from "../src/lib/detail-groups.ts";
import type { Detail } from "../src/lib/suggest-details.ts";

const d = (key: string): Detail => ({ key, label: key, now: "", input: "text" });
test("details stand in a few groups, none left out and none twice", () => {
  const keys = ["name", "aliases", "countries", "place", "a.city", "a.capacity", "a.closed", "category", "summary", "photo", "a.something_new"];
  const groups = detailGroups(keys.map(d));
  assert.deepEqual(groups.map((g) => [g.key, g.details.map((x) => x.key)]), [
    ["name", ["name", "aliases", "summary", "photo"]], ["where", ["place", "countries", "a.city"]], ["more", ["category", "a.capacity", "a.closed", "a.something_new"]],
  ]);
  assert.deepEqual(groups.flatMap((g) => g.details.map((x) => x.key)).sort(), [...keys].sort());
  // A film is nowhere, so it has no such group.
  assert.deepEqual(detailGroups(["name", "a.director"].map(d)).map((g) => g.key), ["name", "more"]);
});
test("a label is short in the list", () => {
  assert.deepEqual(["The place on the map", "The line about it", "Seats"].map(shortLabel), ["Place", "Line about it", "Seats"]);
});
