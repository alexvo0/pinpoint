import assert from "node:assert/strict";
import { test } from "node:test";
import { partNames } from "../src/lib/names-line.ts";

test("the parts below a list are named, as many as fit in a line", () => {
  assert.equal(partNames(["SuperHalfs"]), "SuperHalfs");
  assert.equal(partNames(["SuperHalfs", "World Trail Majors"]), "SuperHalfs and World Trail Majors");
  assert.equal(partNames(["Ironman 70.3", "Ironman", "Challenge Family"]), "Ironman 70.3, Ironman and 1 more");
  assert.equal(partNames(["Pulitzer Prize for Fiction winners", "Booker Prize winners"]), "Pulitzer Prize for Fiction winners and 1 more");
});
