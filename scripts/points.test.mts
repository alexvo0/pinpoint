import assert from "node:assert/strict";
import { test } from "node:test";
import { together } from "../src/lib/points.ts";

test("points close together become one with a number, and none is lost", () => {
  assert.deepEqual(together([[0, 0], [1, 0], [50, 50]], 5), [[0.5, 0, 2], [50, 50, 1]]);
  const many = Array.from({ length: 400 }, (_, i): [number, number] => [i % 37, i % 11]);
  assert.equal(together(many, 4).reduce((n, p) => n + p[2], 0), 400);
  assert.deepEqual(together([], 5), []);
});
