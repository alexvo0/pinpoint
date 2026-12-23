import assert from "node:assert/strict";
import { test } from "node:test";
import { groupByTheme, inOrder, type HomeTheme } from "../src/lib/home-themes.ts";

const [TRAVEL, SPORTS, CARS] = [1, 2, 3];
const themes = (own: Record<number, boolean> = {}): HomeTheme[] =>
  [[TRAVEL, "travel"], [SPORTS, "sports"], [CARS, "cars"]].map(([id, key]) => ({ id: id as number, key: key as string, name: key as string, shown: own[id as number] ?? null }));
const l = (id: string, ...t: number[]) => ({ id, themes: t });
const says = (g: ReturnType<typeof groupByTheme>) => g.map((x) => `${x.theme?.key ?? "-"}:${x.ids.join("")}`);

test("a list in two themes doesn't make a second theme", () => {
  assert.deepEqual(says(groupByTheme([l("a", SPORTS, CARS), l("b", SPORTS)], themes())), ["sports:ab"]);
  assert.deepEqual(says(groupByTheme([l("a", SPORTS, CARS), l("b", CARS)], themes())), ["cars:ab"]);
});
test("groups stand in the order of the lists, without a theme last", () => {
  assert.deepEqual(says(groupByTheme([l("x"), l("a", SPORTS), l("b", TRAVEL), l("c", SPORTS)], themes())), ["sports:ac", "travel:b", "-:x"]);
});
test("a theme you took off is not used, one you added goes first or stands empty", () => {
  const lists = [l("a", SPORTS, CARS), l("b", SPORTS), l("c", TRAVEL)];
  assert.deepEqual(says(groupByTheme(lists, themes({ [TRAVEL]: false }))), ["sports:ab", "-:c"]);
  assert.deepEqual(says(groupByTheme(lists, themes({ [CARS]: true }))), ["cars:a", "sports:b", "travel:c"]);
  assert.deepEqual(says(groupByTheme([l("c", TRAVEL)], themes({ [CARS]: true }))), ["travel:c", "cars:"]);
  assert.deepEqual(groupByTheme([], themes()), []);
});
test("a new order within one theme leaves the other lists where they are", () => {
  const lists = [l("a", SPORTS), l("b", TRAVEL), l("c", SPORTS), l("d"), l("e", SPORTS)];
  assert.equal(inOrder(lists, ["e", "a", "c"]).map((x) => x.id).join(""), "ebadc");
  assert.equal(inOrder(lists, ["b", "a", "c", "e"]).map((x) => x.id).join(""), "bacde");
});
