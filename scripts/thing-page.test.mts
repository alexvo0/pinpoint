import assert from "node:assert/strict";
import { test } from "node:test";
import { countsFor, inOrder, type Reach } from "../src/lib/counts-for.ts";
import { isBare, logDate, logLines } from "../src/lib/log-lines.ts";

const r = (list_id: number, reach: number, total: number, offered = true): Reach => ({ list_id, reach, total, offered });
const ids = (all: Reach[]) => all.map((x) => x.list_id);
const BAR = [r(1, 4, 7), r(2, 3, 195), r(3, 0, 50), r(4, 0, 9000), r(5, 2, 198), r(6, 0, 20)];

test("near to far, and never a continent on a bar", () => {
  const all = countsFor(BAR, new Set(["1", "2", "3", "4", "5", "6"]), "restaurant", true);
  assert.deepEqual(ids(all.mine), [6, 3, 4, 5, 2]);
  assert.deepEqual(ids(countsFor([r(1, 4, 7), r(2, 0, 195)], new Set(["1", "2"]), "country", true).mine), [2, 1]);
});

test("every list it is on that you don't follow, without its city and country", () => {
  const c = countsFor([...BAR, r(7, 0, 300), r(8, 0, 5000, false)], new Set(["2"]), "restaurant", true);
  assert.deepEqual([ids(c.mine), ids(c.others)], [[2], [6, 3, 7, 4]]);
  const race = [r(464, 0, 257), r(479, 0, 36), r(478, 0, 21), r(465, 0, 5), r(1, 1, 90), r(9, 1, 30)];
  assert.deepEqual(ids(countsFor(race, new Set(), "event", true).others), [465, 478, 479, 464], "the shortest is what it is known for");
  assert.deepEqual(ids(countsFor([r(464, 0, 257), r(1, 1, 90), r(9, 1, 30), r(8, 1, 7)], new Set(), "event", true).others), [464, 9, 1]);
  assert.deepEqual(ids(countsFor([r(2, 3, 195)], new Set(), "stadium", false).others), [2]);
  assert.deepEqual(ids(countsFor([r(2, 3, 195)], new Set(), "stadium", true).others), []);
});

test("the list it is on stands above its country, followed or not; in one step yours first, then the shortest", () => {
  const l = (id: string, reach: number, follows: boolean, total: number) => ({ id, reach, follows, total });
  const order = (rows: ReturnType<typeof l>[]) => inOrder(rows).map((x) => x.id);
  assert.deepEqual(order([l("1", 3, true, 197), l("2", 0, false, 93)]), ["2", "1"]);
  assert.deepEqual(order([l("1", 3, true, 197), l("2", 2, true, 206), l("3", 0, false, 25), l("4", 0, true, 590), l("5", 0, true, 40)]), ["5", "4", "3", "2", "1"]);
  assert.deepEqual(order([l("9", 1, true, 1275), l("8", 0, false, 3425)]), ["8", "9"]);
});

test("offers up to three lists it is on, the shortest first, unless you follow one with it", () => {
  assert.equal(countsFor(BAR, new Set(["2"]), "restaurant", true).asks[0].list_id, 6);
  assert.equal(countsFor(BAR, new Set(["6"]), "restaurant", true).asks.length, 0);
  assert.equal(countsFor([r(4, 0, 9000)], new Set(), "restaurant", true).asks[0].list_id, 4);
  assert.deepEqual(ids(countsFor([...BAR, r(7, 0, 8), r(8, 0, 5, false)], new Set(), "restaurant", true).asks).slice(0, 3), [7, 6, 3]);
  assert.equal(countsFor([r(2, 3, 195)], new Set(), "stadium", true).asks.length, 0);
  assert.equal(countsFor(BAR, new Set(), "restaurant", false).asks.length, 0);
});

test("a log in a few words", () => {
  const bare = { year: null, month: null, day: null, rating: null, note: "", private: false, mode: "", fields: {}, companions: [], price: null };
  assert.equal(isBare(bare), true);
  const full = { ...bare, year: 2024, month: 6, day: 3, companions: ["Ann", "Bo"], price: { amount: 12.5, currency: "EUR" }, fields: { venue: { name: "Kit Kat Club" }, progress: { done: 3, total: 10 } } };
  assert.deepEqual(logLines(full), ["Kit Kat Club", "3 of 10", "With Ann, Bo", "€12.50"]);
  assert.deepEqual([logDate(full), logDate({ ...full, day: null }), logDate({ ...full, month: null, day: null }), logDate(bare)], ["3 Jun 2024", "Jun 2024", "2024", ""]);
  assert.equal(isBare({ ...bare, private: true }), false);
});
