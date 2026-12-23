import assert from "node:assert/strict";
import { test } from "node:test";
import { readPrice } from "../src/lib/currency.ts";
import { listFacts, type RawFacts, type ThingRef } from "../src/lib/list-facts.ts";

const ref = (name: string): ThingRef => ({ id: name, name, slug: name, type: "x", street: null, city: null });
const none: RawFacts = { done: 0, places: {}, far: null, nums: {}, groups: {}, decade: null, first: null, dated: 0, best_year: null, visits: null, rated: null };
const says = (raw: Partial<RawFacts>, category: string) => listFacts({ ...none, ...raw }, category, (t) => t.name).map((f) => `${f.value} ${f.label}${f.note ? `: ${f.note}` : ""}`);

test("nothing ticked, or one country, says nothing", () => {
  assert.deepEqual(says({}, "stadium"), []);
  assert.deepEqual(says({ done: 1, places: { country: { n: 1, top: "Spain", most: 1 } } }, "stadium"), []);
});
test("furthest apart without a home city, from home with one", () => {
  assert.deepEqual(says({ done: 2, far: { km: 15322.3, a: ref("New York"), b: ref("Singapore") } }, "mcdonalds"), ["15,320 km furthest apart: New York and Singapore"]);
  assert.deepEqual(says({ done: 2, far: { km: 10485.6, a: ref("Singapore"), b: null } }, "mcdonalds"), ["10,490 km furthest from home: Singapore"]);
});
test("two restaurants are named by their city, in one city by their street", () => {
  const at = (street: string, city: string): ThingRef => ({ ...ref(street), city });
  const far = (a: ThingRef, b: ThingRef) => listFacts({ ...none, done: 2, far: { km: 5, a, b } }, "mcdonalds", (t) => t.name, (t) => t.city ?? t.name)[0].note;
  assert.equal(far(at("Damrak 8", "Amsterdam"), at("71st Ave", "New York")), "Amsterdam and New York");
  assert.equal(far(at("Damrak 8", "Amsterdam"), at("Bijlmerplein 368", "Amsterdam")), "Damrak 8 and Bijlmerplein 368");
});
test("a sum needs every number, a record nearly every one", () => {
  const pieces = { sum: 300, max: 200, max_ref: ref("Big"), min: 100, min_ref: ref("Small") };
  assert.deepEqual(says({ done: 5, nums: { pieces: { ...pieces, n: 5 } } }, "lego_set"), ["300 pieces in all", "200 most pieces: Big"]);
  assert.deepEqual(says({ done: 5, nums: { pieces: { ...pieces, n: 4 } } }, "lego_set"), ["200 most pieces: Big"]);
  assert.deepEqual(says({ done: 5, nums: { pieces: { ...pieces, n: 3 } } }, "lego_set"), []);
});
test("the length of a race track is not a distance you rode", () => {
  const length_km = { n: 2, sum: 9, max: 5, max_ref: ref("Spa"), min: 4, min_ref: ref("Zandvoort") };
  assert.deepEqual(says({ done: 2, nums: { length_km } }, "race_track"), []);
});
test("the highest price keeps its own currency, and is never for a profile", () => {
  const price = { amount: 90, currency: "USD", eur: 81.4, ref: ref("Le Bernardin") };
  assert.deepEqual(says({ done: 2, price }, "restaurant"), ["$90 most expensive: Le Bernardin, about €81"]);
  assert.deepEqual(says({ done: 2, price: { ...price, currency: "EUR", amount: 12.5, eur: 12.5 } }, "restaurant"), ["€12.50 most expensive: Le Bernardin"]);
  assert.equal(listFacts({ ...none, done: 2, price }, "restaurant", (t) => t.name)[0].own, true);
});
test("a price is read with a comma or a point", () => {
  assert.deepEqual(["12,50", "12.5", "1.250", "1,250.75", "1.250,75", "35000", "0", "-3", "abc", ""].map(readPrice), [12.5, 12.5, 1250, 1250.75, 1250.75, 35000, null, null, null, null]);
});
test("the facts of a category come first, stars with how many share them", () => {
  const raw = { done: 5, rated: { rating: 9, n: 3, ref: ref("Orbital") }, groups: { author: { n: 4, top: "Hilary Mantel", most: 2 } }, decade: { from: 1980, most: 2 }, first: { year: 2004, ref: ref("Flesh") }, dated: 2 };
  assert.deepEqual(says(raw, "book"), ["★ 4.5 best rated: Orbital +2", "2 most by one author: Hilary Mantel", "1980s most from: 2 of your 5", "2004 first: Flesh"]);
});

test("the best rated in stars, or out of 10 for who prefers that", () => {
  const raw = { ...none, done: 3, rated: { rating: 9, n: 1, ref: ref("Cabaret") } };
  const best = (outOf: 5 | 10) => listFacts(raw, "musical", (t) => t.name, undefined, outOf)[0].value;
  assert.deepEqual([best(5), best(10)], ["★ 4.5", "9/10"]);
});
