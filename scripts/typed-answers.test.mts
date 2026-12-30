import assert from "node:assert/strict";
import { test } from "node:test";
import { alsoSaid, isNamed, matchesChoice, withAlso, type AddedChoice } from "../src/lib/choices.ts";
import { closeness, firstAnswer, many, placeOf, sorted, tables, toSend } from "../src/lib/typed-answers.ts";
import type { TypedAnswer } from "../src/lib/admin-types.ts";

const SEATS = ["Stalls", "Dress circle", "Royal circle", "Grand circle", "Upper circle", "Balcony", "Box", "Orchestra", "Mezzanine"];
const answer = (typed: string, choices: (string | object)[], more: Partial<TypedAnswer> = {}): TypedAnswer => ({ entity: "1", name: "Cabaret", type: "musical", field: "stand", label: "Seat area", key: typed.toLowerCase(), answer: typed, people: 1, at: "",
  shared: false, wide: true, things: 1, root: 1, where: null, choices: choices.map((c) => ({ everywhere: true, ...(typeof c === "string" ? { name: c } : c) })), ...more });
const seat = (typed: string, more: Partial<TypedAnswer> = {}) => firstAnswer(answer(typed, SEATS, more));
const stand = (typed: string, choices: string[], more: Partial<TypedAnswer> = {}) => firstAnswer(answer(typed, choices, { type: "race_track", label: "Stand", wide: false, ...more }));
const same = (name: string) => ({ answer: "same", into: { name } });

test("what is clearly one of them is filled in", () => {
  assert.deepEqual(["Dress circel", "Stall", "the stalls", "Box 4", "Stalls row C", "Upper"].map((s) => seat(s)), ["Dress circle", "Stalls", "Stalls", "Box", "Stalls", "Upper circle"].map(same));
  assert.deepEqual(stand("GA", ["General Admission", "Grandstand K"]), same("General Admission"));
  assert.equal(closeness("F1", "Formula 1"), 2);
  assert.equal(closeness("F1", "Formula 2"), 0);
  assert.equal(closeness("Gershwin Theater", "Gershwin Theatre"), 2);
});
test("what can be several stays open, with those on top", () => {
  assert.equal(seat("Circle"), null);
  const { near, rest } = sorted(answer("Circle", SEATS));
  assert.deepEqual([near.map((c) => c.name), rest.length], [["Dress circle", "Royal circle", "Grand circle", "Upper circle"], 5]);
  assert.equal(firstAnswer(answer("Palace", [{ name: "Palace Theatre", city: "London" }, { name: "Palace Theatre", city: "New York" }], { field: "venue", shared: true })), null);
});
test("a seat number is not used, a stand with a number is another stand", () => {
  assert.deepEqual(seat("Row F, 12"), { answer: "decline" });
  assert.equal(stand("Grandstand 5", ["Grandstand 6", "Grandstand", "Grandstand 5A"]), null);
});
test("new when two people typed it, but never a theatre by itself", () => {
  assert.equal(seat("Gallery"), null);
  assert.deepEqual(seat("Gallery", { people: 2 }), { answer: "add", name: "Gallery", city: "", scope: "all" });
  assert.deepEqual(stand("Raidillon", ["General Admission"], { people: 2 }), { answer: "add", name: "Raidillon", city: "", scope: "thing" });
  assert.equal(firstAnswer(answer("Our barn", [], { field: "venue", people: 3, shared: true })), null);
});
test("a table per detail says what is there everywhere", () => {
  const all = [answer("Circle", SEATS), answer("Raidillon", [{ name: "Tribune 1", everywhere: false }, "General Admission"], { root: 2, type: "race_track", label: "Stand", wide: false }), answer("Gallery", SEATS, { entity: "2", things: 3 })];
  assert.deepEqual(tables(all).map((t) => [t.rows.map((r) => r.answer), t.have.length]), [[["Circle", "Gallery"], 9], [["Raidillon"], 1]]);
  assert.deepEqual([many("Seat area"), many("Series"), many("Stand or seat"), placeOf(all[2]), placeOf({ ...all[0], where: "Playhouse Theatre" })], ["Seat areas", "Series", "Stands or seats", "Cabaret and 2 more", "Cabaret, Playhouse Theatre"]);
  assert.deepEqual(toSend(all[0], { answer: "decline" }), { entity: "1", field: "stand", key: "circle", typed: "Circle", answer: "decline" });
});
test("other words lead to the answer they are", () => {
  const [stalls, dress] = withAlso([{ name: "Stalls" }, { name: "Dress circle" }], [{ name: "Dress circle", typed: "Circle", field: "stand" } as AddedChoice, { name: "Dress circle", typed: "The posh bit", field: "stand" } as AddedChoice]);
  assert.deepEqual([stalls.also, dress.also], [undefined, ["Circle", "The posh bit"]]);
  assert.ok(isNamed(dress, "circle") && matchesChoice(dress, "posh") && !matchesChoice(stalls, "circle"));
  assert.deepEqual([alsoSaid(dress, "circle"), alsoSaid(dress, "posh"), alsoSaid(dress, "dress"), alsoSaid(dress, "dress circle")], ["Circle", "The posh bit", undefined, undefined]);
});
