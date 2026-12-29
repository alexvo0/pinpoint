import assert from "node:assert/strict";
import { test } from "node:test";
import { whyClosed } from "../src/lib/closed-list.ts";

test("a list where nothing can be added says why, where we know", () => {
  assert.equal(whyClosed("world-heritage-in-italy", "whs", "World Heritage in Italy"), "Only UNESCO\u2019s own sites are on this list");
  assert.equal(whyClosed("booker-prize-winners", "book", "Booker Prize winners"), "Only winners are on this list");
  assert.equal(whyClosed("top-museums-in-london", "museum", "Top museums in London"), "Only our own choice is on this list");
  assert.equal(whyClosed("cars", "car", "Cars"), null);
});
