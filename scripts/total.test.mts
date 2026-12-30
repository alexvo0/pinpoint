import assert from "node:assert/strict";
import { test } from "node:test";
import { doneText, isFinished, showsTotal, usualTotal, type TotalRule } from "../src/lib/total.ts";

const rule = (r: Partial<TotalRule> = {}): TotalRule => ({ list: null, mine: null, made: false, ...r });
const c = (done: number, total: number) => ({ done, total });

test("a total shows up to 100 things, unless the list says otherwise", () => {
  assert.equal(showsTotal(c(3, 100), rule()), true);
  assert.equal(showsTotal(c(3, 101), rule()), false);
  assert.equal(showsTotal(c(58, 197), rule({ list: true })), true);
  assert.equal(showsTotal(c(9, 78), rule({ list: false })), false);
});
test("what somebody chose under Following goes before the list", () => {
  assert.equal(showsTotal(c(9, 78), rule({ list: false, mine: true })), true);
  assert.equal(showsTotal(c(3, 17), rule({ mine: false })), false);
  assert.equal(usualTotal(c(3, 17), rule({ mine: false })), true);
});
test("your own list of things you did has no total, until something is open or you ask for one", () => {
  assert.equal(showsTotal(c(12, 12), rule({ made: true })), false);
  assert.equal(showsTotal(c(12, 13), rule({ made: true })), true);
  assert.equal(showsTotal(c(12, 12), rule({ made: true, list: true })), true);
  assert.equal(showsTotal(c(12, 12), rule()), true);
});
test("finished: everything done, but not a list of things you did", () => {
  assert.equal(isFinished(c(25, 25), rule()), true);
  // Over a hundred only when the back-end says "Always a total" (Alex, 30 Dec 2026).
  assert.equal(isFinished(c(590, 590), rule()), false);
  assert.equal(isFinished(c(590, 590), rule({ list: true })), true);
  assert.equal(isFinished(c(24, 25), rule()), false);
  assert.equal(isFinished(c(0, 0), rule()), false);
  assert.equal(isFinished(c(12, 12), rule({ made: true })), false);
  assert.equal(isFinished(c(12, 12), rule({ made: true, list: true })), true);
});
test("in words", () => {
  assert.equal(doneText(c(58, 197), rule({ list: true }), "visited"), "58 of 197 visited");
  assert.equal(doneText(c(1022, 41167), rule(), "visited"), "1,022 visited");
});
