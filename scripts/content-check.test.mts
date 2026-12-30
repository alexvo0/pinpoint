import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLines, loneGroups } from "../src/lib/content-check.ts";
import type { Draft, LoneList } from "../src/lib/admin-types.ts";

const draft = (check: Draft["check"], more: Partial<Draft> = {}) =>
  ({ check, credit: { attribution: "Wikidata", licence: "CC0 1.0", url: "https://www.wikidata.org" }, source: "Wikidata", on: 8, hosts: 0, could_be_in: [{ id: "7", name: "Runs" }], ...more }) as Draft;
const read = (d: Draft) => Object.fromEntries(checkLines(d, () => "things").map((l) => [l.key, [l.text, l.open ?? null]]));

test("a list from before the rules shows what nobody said yet", () => {
  assert.deepEqual(checkLines(draft(null), () => "things").filter((l) => l.open).map((l) => l.key), ["part", "picked", "changes", "missing"]);
});
test("the majors: part of Runs, a badge, and nothing left to look at", () => {
  const r = read(draft({ part_of: "7", famous: true, picked_by: "Abbott World Marathon Majors", picked_url: "https://www.worldmarathonmajors.com", changes: "Every year", missing: false }));
  assert.deepEqual(r.part, ["Runs", null]);
  assert.deepEqual(r.short, ["A badge when finished, always in Explore", null]);
  assert.deepEqual(r.size, ["8 things, 0.03 MB", null]);
  assert.ok(Object.values(r).every(([, open]) => open === null));
});
test("what goes against a rule is said", () => {
  const r = read(draft({ bigger: "Mountains", picked_by: "A club", changes: "Never", missing: true }, { on: 282, credit: { attribution: "x", licence: "CC BY-SA 4.0", url: null } }));
  assert.equal(r.part[0], "Nothing yet. Mountains is still to make");
  assert.equal(r.short[0], "No");
  assert.ok(r.picked[1] && r.source[1] && r.missing[1]);
});
test("lists without a catalogue, by what to do", () => {
  const l = (name: string, bigger: string | null, match: LoneList["match"] = null) => ({ id: name, name, bigger, match }) as LoneList;
  const g = loneGroups([l("Capitals", null, { id: "1", name: "Cities" }), l("50 Best", "Restaurants"), l("Wonders", "Landmarks"), l("Stirling", "Landmarks"), l("Countries", "none"), l("Season", null)]);
  assert.deepEqual([g.ready.map((x) => x.name), g.make.map(([n, r]) => [n, r.length]), g.open.map((x) => x.name), g.alone.map((x) => x.name)],
    [["Capitals"], [["Landmarks", 2], ["Restaurants", 1]], ["Season"], ["Countries"]]);
});
