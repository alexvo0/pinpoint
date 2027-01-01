import assert from "node:assert/strict";
import { test } from "node:test";
import { placeOf, placeOnMap } from "../src/lib/place-line.ts";

test("every ski resort says its country, also when we know a town", () => {
  assert.equal(placeOf("ski_resort", "Kufstein", "AT"), "Austria");
  assert.equal(placeOf("ski_resort", "Austria", "AT"), "Austria");
  assert.equal(placeOf("ski_resort", "Bosnia and Herzegovina", "BA"), "Bosnia and Herzegovina");
  assert.equal(placeOf("ski_resort", "Türkiye", "TR"), "Türkiye");
  assert.equal(placeOf("ski_resort", "2 countries", null), "2 countries");
  assert.equal(placeOnMap("ski_resort", "Kufstein, Austria"), "Austria");
  assert.equal(placeOnMap("ski_resort", null), null);
});

test("what mostly lies outside a town says its country too", () => {
  for (const type of ["race_track", "whs", "national_park", "festival", "rail_journey"]) assert.equal(placeOf(type, "Berlin", "DE"), "Germany");
});

test("anything else keeps its city", () => {
  assert.equal(placeOf("museum", "Amsterdam", "NL"), "Amsterdam");
  assert.equal(placeOf("stadium", "Liverpool", "GB"), "Liverpool");
  assert.equal(placeOf("artist", null, null), null);
  assert.equal(placeOnMap("museum", "Amsterdam, Netherlands"), "Amsterdam, Netherlands");
});

test("a run says its country, because its name has the city; other events keep their town", () => {
  assert.equal(placeOf("run", "Amsterdam", "NL"), "Netherlands");
  assert.equal(placeOf("event", "Paris", "FR"), "Paris");
});
