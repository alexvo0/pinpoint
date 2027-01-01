import assert from "node:assert/strict";
import { test } from "node:test";
import { NOTHING_SAID, sayer, type SaidRows } from "../src/lib/said.ts";

const ALL: SaidRows = {
  lists: [[3, "Grand Tour", 1], [1, "Monument", 2], [5, "Women’s WorldTour", 2], [2, "WorldTour", 4], [4, "Ironman", 1]],
  things: { 10: [2, 1, 5], 11: [1, 2], 12: [2, 3], 13: [5], 14: [4], 15: [2] },
};

test("the shortest list first, and the WorldTour once", () => {
  const say = sayer(ALL);
  assert.deepEqual(say("10", "Paris–Roubaix"), ["Monument", "WorldTour"]);
  assert.deepEqual(say("12", "Tour de France"), ["Grand Tour", "WorldTour"]);
  assert.deepEqual(say("13", "Trofeo Alfredo Binda"), ["Women’s WorldTour"]);
  assert.deepEqual(say("99", "Club race"), []);
});
test("never what the name says", () => {
  assert.deepEqual(sayer(ALL)("14", "Ironman Copenhagen"), []);
  assert.deepEqual(sayer(ALL)("14", "Norseman"), ["Ironman"]);
});
test("on a list itself neither that list, nor one that all of it is on", () => {
  assert.deepEqual(sayer(ALL, "2")("10", "Paris–Roubaix"), ["Monument"]);
  assert.deepEqual(sayer(ALL, "1")("11", "Milan–San Remo"), []);
  assert.deepEqual(sayer(ALL, "1")("10", "Paris–Roubaix"), [], "not only the women's");
  assert.deepEqual(sayer(ALL, "464")("11", "Milan–San Remo"), ["Monument", "WorldTour"]);
  assert.deepEqual(sayer(NOTHING_SAID, "1")("11", "Milan–San Remo"), []);
});
test("the ski area of a resort, not on the page of that area", () => {
  const ski: SaidRows = { ...NOTHING_SAID, facts: { 1: ["Sellaronda", "Dolomiti Superski"], 2: ["Grandvalira"] } };
  assert.deepEqual(sayer(ski, "386")("1", "Alta Badia"), ["Sellaronda", "Dolomiti Superski"]);
  assert.deepEqual(sayer(ski, "386", "ski_areas:sellaronda")("1", "Alta Badia"), ["Dolomiti Superski"]);
  assert.deepEqual(sayer(ski)("2", "Grandvalira"), []);
});
