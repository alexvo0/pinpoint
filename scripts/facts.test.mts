import assert from "node:assert/strict";
import test from "node:test";
import { detailLabel, factFields } from "../src/lib/facts.ts";
import { withoutSports } from "../src/lib/venues.ts";

test("clubs are only asked where sports are played", () => {
  assert.equal(withoutSports(["musical"]), true);
  assert.equal(withoutSports(["artist", "musical"]), true);
  assert.equal(withoutSports(["artist", "basketball"]), false);
  // Nothing known about it: it may be a stadium.
  assert.equal(withoutSports([]), false);
  assert.equal(withoutSports(undefined), false);
});

test("what makes no sense for a thing is left out, unless it is filled in", () => {
  const keys = (fields: Parameters<typeof factFields>[1], not?: string[]) => factFields("stadium", fields, not).map((f) => f.key);
  assert.deepEqual(keys({}), ["a.city", "a.clubs", "a.capacity", "a.closed", "a.reopens"]);
  assert.deepEqual(keys({}, ["clubs", "reopens"]), ["a.city", "a.capacity", "a.closed"]);
  assert.deepEqual(keys({ "a.clubs": [] }, ["clubs"]), ["a.city", "a.capacity", "a.closed", "a.reopens"]);
  assert.deepEqual(keys({ "a.clubs": ["Ajax"] }, ["clubs"]), ["a.city", "a.clubs", "a.capacity", "a.closed", "a.reopens"]);
  assert.equal(detailLabel("a.clubs", "stadium"), "Clubs that play here");
});
