import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutFor, daysAgo, didThis, lineFor, yearsAgo } from "../src/lib/about.ts";

test("below the name and in the card: only what we know, never twice", () => {
  const track = { town: "Zandvoort", length_km: 4.259, f1_first_year: 1952, f1_last_year: 2026 };
  assert.deepEqual(lineFor("race_track", track, "Circuit Zandvoort"), ["Zandvoort"]);
  assert.deepEqual(aboutFor("race_track", track, "Circuit Zandvoort"), [{ label: "Length", value: "4.259 km" }, { label: "Formula 1", value: "1952 to 2026" }]);
  assert.deepEqual(aboutFor("race_track", {}, "X"), []);
  assert.deepEqual(aboutFor(null, { anything: 1 }, "X"), []);
  assert.deepEqual(lineFor("car", { make: "Citroën" }, "Citroën C3"), []);
  assert.equal(aboutFor("car", { generations: [{ name: "First", from: 2002 }, { name: "Mk2" }] }, "C3")[0].value, "First (2002), Mk2");
  assert.deepEqual(aboutFor("country", { capital: "Peru", officialName: "Peru" }, "Peru"), [{ label: "Capital", value: "Peru" }]);
});

test("a website: without trackers, and never anything but a web address", () => {
  const site = (website: unknown) => aboutFor("restaurant", { website }, "X");
  assert.deepEqual(site("https://www.a.com/x?utm_source=ig&fbclid=1&t=2"), [{ label: "Website", value: "a.com", href: "https://www.a.com/x?t=2" }]);
  for (const bad of ["javascript:alert(1)", "a.com", 5, "https://"]) assert.deepEqual(site(bad), []);
});

test("words", () => {
  assert.equal(didThis("Been here", 1), "was here");
  assert.equal(didThis("Been here", 3), "were here");
  assert.equal(didThis("Something new", 2), "logged this");
  assert.deepEqual([yearsAgo(1), yearsAgo(3), yearsAgo(12)], ["One year ago", "Three years ago", "12 years ago"]);
  assert.deepEqual(["2026-12-24", "2026-12-25", "2026-12-23", "2026-12-20", "2026-12-01"].map((d) => daysAgo(d, "2026-12-24")), ["Today", "Today", "Yesterday", "4 days ago", "3 weeks ago"]);
});
