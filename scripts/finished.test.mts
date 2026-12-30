import assert from "node:assert/strict";
import { test } from "node:test";
import { fewTitle, finishedLine, yearsText } from "../src/lib/finished.ts";
import { isFinished, isNearly } from "../src/lib/total.ts";

const none = { list: null, mine: null, made: false }, all = { done: 25, total: 25 }, more = { done: 25, total: 26, holds: true };
test("a finished list says when, in one short line", () => {
  assert.equal(finishedLine(all, null), "Finished");
  assert.equal(finishedLine(all, { from: 2016, to: 2026 }), "Finished, 2016 to 2026");
  assert.equal(finishedLine(all, { from: 2026, to: 2026 }), "Finished in 2026");
  assert.equal(finishedLine({ done: 61, total: 61 }, { year: 2026, from: 2010, to: 2026 }), "Finished up to 2026");
  assert.equal(finishedLine({ done: 61, total: 62 }, { year: 2026, from: 2010, to: 2026 }), "1 new since 2026");
  assert.equal(finishedLine(more, { from: 2016, to: 2026, again: [] }), "Finished in 2026. 1 new since then");
  assert.equal(finishedLine(more, { from: 2016, to: 2026, again: ["9"] }), "Finished in 2026. 1 open again");
  assert.equal(finishedLine({ done: 25, total: 28 }, { again: ["9"] }), "Finished. 1 open again, 2 new");
  assert.equal(yearsText({ from: 2016, to: 2026 }), "2016 to 2026");
  assert.equal(yearsText({ from: null, to: null }), null);
});
test("what stands above the ones that are left", () => {
  assert.equal(fewTitle({ done: 23, total: 25 }, null), "2 to go");
  assert.equal(fewTitle(more, { again: ["9"] }), "Open again");
  assert.equal(fewTitle(more, { again: [] }), "New");
  assert.equal(fewTitle({ done: 61, total: 62, holds: true }, { year: 2026 }), "1 to go");
});
test("the last few, and a badge that stays", () => {
  assert.deepEqual([[11, 12], [10, 12], [23, 25], [22, 25], [45, 50], [44, 50], [0, 5], [3, 4], [25, 25]].map(([done, total]) => isNearly({ done, total })),
    [true, false, true, false, true, false, false, false, false]);
  assert.ok(isFinished(all, none) && isFinished(more, none) && !isFinished({ done: 25, total: 26 }, none));
  assert.ok(!isFinished(all, { ...none, made: true }));
});
test("only a list that shows a total can be finished", () => {
  assert.ok(!isFinished(all, { ...none, list: false }) && !isFinished(more, { ...none, list: false }));
  assert.ok(!isFinished({ done: 197, total: 197 }, none) && isFinished({ done: 197, total: 197 }, { ...none, list: true }));
  assert.ok(isFinished(all, { ...none, list: false, mine: true }));
});
