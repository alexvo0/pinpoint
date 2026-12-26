import assert from "node:assert/strict";
import { test } from "node:test";
import { healthParts, seconds, verdict, type Health } from "../src/lib/health-text.ts";

const well: Health = {
  now: "2026-12-25T16:00:00Z", since: "2026-12-24T16:00:00Z", states: { errors: "good", gaps: "good", speed: "good", storage: "good", copy: "good" },
  calls: 1719, slow: 94, failed: 0, areas: [], failures: [], gaps: [], db: 241e6, files: 69e6, copy: "2026-12-25T12:16:39Z", copies: 1, days: [],
};
const part = (h: Health, key: string) => healthParts(h).find((p) => p.key === key)!;

test("a good day says so in one line", () => {
  assert.deepEqual(verdict(healthParts(well)), { state: "good", title: "All is well", line: "Nothing for you to do." });
  assert.equal(part(well, "speed").value, "94%");
  assert.equal(part(well, "copy").value, "3 h ago");
  assert.equal(part(well, "copy").line, "1 copy kept, each for 30 days");
});

test("what needs somebody comes first, with what is wrong in words", () => {
  const h: Health = {
    ...well, failed: 2, states: { ...well.states, errors: "look", gaps: "look" },
    failures: [{ id: "2", at: well.since, area: "search", why: "time", ms: 3000 }, { id: "1", at: well.since, area: "list", why: "time", ms: 3000 }],
    gaps: [{ type: "whs", detail: "year", missing: 120, total: 1275, look: true }, { type: "museum", detail: "a.museum_type", missing: 2942, total: 6679, look: false }],
  };
  const parts = healthParts(h);
  assert.deepEqual(parts.map((p) => p.key), ["errors", "gaps", "speed", "storage", "copy"]);
  assert.equal(parts[0].line, "Search and a list");
  assert.equal(parts[1].value, "120");
  assert.equal(parts[1].line, "World Heritage Sites without a year");
  assert.deepEqual(verdict(parts), { state: "look", title: "Two things to check", line: "The other three are fine." });
});

test("without a copy, or with nothing counted, it doesn't pretend", () => {
  const h: Health = { ...well, copy: null, copies: 0, calls: 0, slow: 0, states: { ...well.states, copy: "bad" } };
  assert.equal(part(h, "copy").value, "None");
  assert.equal(part(h, "speed").line, "Nothing counted yet");
  assert.equal(verdict(healthParts(h)).title, "One thing to check");
});

test("fourteen squares, empty where a day wasn't kept", () => {
  const h: Health = { ...well, days: [{ day: "2026-12-23", part: "errors", state: "bad" }, { day: "2026-12-25", part: "errors", state: "good" }] };
  const { days } = part(h, "errors");
  assert.equal(days.length, 14);
  assert.deepEqual(days.slice(-3), ["bad", null, "good"]);
});

test("seconds", () => { assert.equal(seconds(88), "0.09 s"); assert.equal(seconds(6687), "6.7 s"); });
