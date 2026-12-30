import assert from "node:assert/strict";
import { test } from "node:test";
import { keepPlace } from "../src/lib/keep-place.ts";

const r = (ids: string, shut = "") => [...ids].map((entityId) => ({ entityId, ...(shut.includes(entityId) && { shut: true }) }));
const ids = (rows: { entityId: string }[]) => rows.map((x) => x.entityId).join("");
const go = (shown: string, rows: string, ticked = "", moves = true, start = true) => ids(keepPlace(r(shown), r(rows), new Set(ticked), { moves, start }));

test("a ticked row stays where it is, also when the order goes by last logged", () => {
  assert.equal(go("abcd", "cabd", "c"), "abcd");
  assert.equal(go("abcd", "dcab", "cd"), "abcd");
});
test("a rating or date given on the page of a thing moves nothing either", () => assert.equal(go("abcd", "cabd"), "abcd"));
test("under Not yet a ticked row stays, and the next one comes in at the end", () => {
  assert.equal(go("abcd", "acde", "b", false), "abcde");
  assert.equal(go("abcd", "cde", "ab", false), "abcde");
  assert.equal(go("abcd", "acde", "b", true), "abcde");
});
test("what is taken off the list goes", () => { assert.equal(go("abcd", "abd"), "abd"); assert.equal(go("abcd", "abd", "", false), "abd"); });
test("something just added comes on top, also after ticks here", () => { assert.equal(go("abcd", "xabcd"), "xabcd"); assert.equal(go("abcd", "cxabd", "c"), "xabcd"); });
test("on a later page the row pushed over from the page before stays away", () => assert.equal(go("efgh", "defg", "h", true, false), "efgh"));
test("an order of the maker is followed", () => assert.equal(go("abcd", "dabc", "", false), "dabc"));
test("a closed thing that was ticked stays among the closed ones", () => {
  const out = keepPlace(r("abc", "c"), r("acb"), new Set("c"), { moves: false, start: true });
  assert.deepEqual(out.filter((x) => x.shut).map((x) => x.entityId), ["c"]);
});
