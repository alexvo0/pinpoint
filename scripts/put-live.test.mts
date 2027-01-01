import assert from "node:assert/strict";
import { test } from "node:test";
import { inTurn, needsLook, type Waiting } from "../src/lib/put-live.ts";

const CHECK = { part_of: null, bigger: "none", picked_by: null, changes: "Never", missing: false };
type Extra = Partial<Omit<Waiting, "ready">> & { ready?: Partial<NonNullable<Waiting["ready"]>> };
const draft = (id: string, name: string, { ready, ...x }: Extra = {}) => ({
  id, name, yours_first: false, kind: "new", status: "waiting", type: "mountain", icon: null, hue: null, questions: 0, on: 20, open: 0, new: 20, changed: 0, gone: 0, aside: 0,
  ready: { themes: ["nature"], check: CHECK, credit: null, source: "By hand", part_of: null, part_live: false, after: null, new_category: false, ...ready }, ...x,
}) as Waiting;

const ALL = [
  draft("1", "Volcanoes", { ready: { part_of: "mountains", after: "2", check: { ...CHECK, bigger: null } } }), draft("2", "Mountains"), draft("3", "Lighthouses", { open: 4 }),
  draft("4", "Best pies", { ready: { check: { ...CHECK, changes: undefined } } }), draft("5", "Hiking huts", { kind: "update", ready: { check: null } }), draft("6", "Peaks", { ready: { part_of: "gone", check: { ...CHECK, bigger: null } } }),
  draft("7", "Operas", { ready: { new_category: true } }), draft("8", "Zoos", { status: "going", open: 3 }),
];

test("what is left to decide, or breaks a rule, goes on its own page", () => {
  assert.deepEqual(ALL.map(needsLook), [null, null, "4 to decide", "Say when we look again", null, null, "Brings a new category", null]);
});
test("the bigger list goes first, whatever the order they were ticked in", () => {
  assert.deepEqual(inTurn(["1", "5", "2"], ALL), { order: ["2", "1", "5"], out: [] });
});
test("a part whose bigger list isn't chosen, or isn't there, waits and says why", () => {
  assert.deepEqual(inTurn(["1", "6", "3", "8"], ALL), { order: ["8"], out: [{ id: "1", why: "Put Mountains live first" }, { id: "6", why: "Put the bigger list live first" }, { id: "3", why: "4 to decide" }] });
});
test("once the bigger list is live the part goes by itself", () => {
  const live = [draft("1", "Volcanoes", { ready: { part_of: "mountains", part_live: true } })];
  assert.deepEqual(inTurn(["1"], live).order, ["1"]);
});
