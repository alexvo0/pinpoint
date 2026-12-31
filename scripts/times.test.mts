import assert from "node:assert/strict";
import { test } from "node:test";
import { askTimes, leaveTime, NO_TIME, readTime, timeText, typeTime, type Parts, type TimeKind } from "../src/lib/times.ts";
import type { FieldDef } from "../src/lib/data.ts";

/** Typed one key after the other, as in the boxes. */
function keys(kind: TimeKind, at: number, typed: string, from: Parts = NO_TIME, long = false): string | null {
  let parts = from, i = at, fresh = true;
  for (const k of typed) { const r = typeTime(kind, parts, i, (fresh ? "" : parts[i]) + k, long); /* The cursor comes to a box with all of it chosen, except for a digit that just went there. */ fresh = r.next !== i && !r.parts[r.next]; parts = r.parts; i = r.next; }
  return timeText(kind, leaveTime(kind, parts, i));
}
test("a lap, only digits", () => {
  assert.equal(keys("lap", 1, "45312"), "0:45.312");
  assert.equal(keys("lap", 1, "453"), "0:45.3");
  assert.equal(keys("lap", 1, "45.3"), "0:45.3");
  assert.equal(keys("lap", 0, "1025"), "1:02.5");
  assert.equal(keys("lap", 1, "7531"), "1:15.31");
  assert.equal(keys("lap", 1, "75", ["1", "", ""]), "1:07");
  assert.equal(keys("lap", 1, "7"), "0:07");
});
test("a finish time", () => {
  assert.equal(keys("finish", 0, "35820"), "3:58:20");
  assert.equal(keys("finish", 0, "15820"), "1:58:20", "a half marathon is no fifteen hours");
  assert.equal(keys("finish", 0, "113005", NO_TIME, true), "11:30:05");
  assert.equal(keys("finish", 0, "25510", NO_TIME, true), "2:55:10");
  assert.equal(keys("finish", 1, "4210"), "0:42:10");
  assert.equal(keys("finish", 0, "358"), "3:58:00");
});
test("half a time is not kept, an empty one comes off", () => {
  assert.equal(timeText("lap", ["", "4", ""]), null);
  assert.equal(timeText("finish", ["3", "", ""]), null);
  assert.equal(timeText("finish", ["3", "58", "2"]), null);
  assert.equal(timeText("lap", ["0", "00", ""]), null);
  assert.equal(timeText("lap", NO_TIME), "");
});
test("what was logged before comes back the same, or stays as it is", () => {
  for (const t of ["0:45.3", "0:45.312", "1:02.5"]) assert.equal(timeText("lap", readTime("lap", t)!), t);
  for (const t of ["3:58:20", "0:42:10", "11:30:05"]) assert.equal(timeText("finish", readTime("finish", t)!), t);
  assert.deepEqual(readTime("lap", "45,3"), ["0", "45", "3"]);
  for (const t of ["45.3 sec", "75.3", "fast", "12:05.1"]) assert.equal(readTime("lap", t), null);
  for (const t of ["3:58", "sub 4", "3:75:00"]) assert.equal(readTime("finish", t), null, "3:58 can be hours or minutes");
});
test("pasted as a whole", () => {
  assert.deepEqual(typeTime("lap", NO_TIME, 1, "1:02.5").parts, ["1", "02", "5"]);
  assert.deepEqual(typeTime("finish", NO_TIME, 0, "3:58:20").parts, ["3", "58", "20"]);
});
test("a lap on a race track is for who drove", () => {
  const all = ["date", "lap_time", "finish_time"].map((key) => ({ key }) as FieldDef), has = (f: FieldDef[]) => f.map((x) => x.key).includes("lap_time");
  assert.equal(has(askTimes(all, "race_track")), false);
  assert.equal(has(askTimes(all, "race_track", { driven: true })), true);
  assert.equal(has(askTimes(all, "race_track", { filled: true })), true);
  assert.equal(has(askTimes(all, "karting_track")), true);
  assert.equal(askTimes(all, "event", { attributes: { distance: "Full distance" } })[2].long, true);
  assert.equal(askTimes(all, "event", { attributes: { distance: "Marathon" } })[2].long, undefined);
});
