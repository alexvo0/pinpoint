import assert from "node:assert/strict";
import { test } from "node:test";
import { leftStars, scrollsPage, slideGives, slideTo } from "../src/lib/rating.ts";

test("where the finger is gives a half star or a whole one", () => {
  const at = (x: number) => slideGives(slideTo(x, 100, 200));
  assert.equal(at(175), 4); // two stars
  assert.equal(at(215), 6); // three
  assert.equal(at(225), 7); // three and a half
  assert.equal(at(20), 1);
  assert.equal(at(400), 10);
});

test("only a first move clearly up or down scrolls the page", () => {
  assert.equal(scrollsPage(1, 14), true);
  assert.equal(scrollsPage(0, 2), false); // a finger that settles
  assert.equal(scrollsPage(8, 12), false); // a crooked slide
});

test("straight up or down from the stars leaves the rating", () => {
  assert.equal(leftStars(5, 60), true);
  assert.equal(leftStars(80, 60), false);
  assert.equal(leftStars(0, 30), false);
});
