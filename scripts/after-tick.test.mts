import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_TICKS, withTick, type Ticked } from "../src/lib/after-tick.ts";
import { readOpened } from "../src/lib/opened.ts";

const t = (entityId: string, on = true, counted = false): Ticked => ({ listId: "1", entityId, on, counted, adding: false });

test("the bar knows what is ticked here, and what the server counted already", () => {
  const two = withTick(withTick(NO_TICKS, t("5")), t("6", true, true));
  assert.deepEqual(two, { on: ["5", "6"], fresh: ["5"] });
  assert.deepEqual(withTick(two, t("5")).on, ["6", "5"]);
  assert.deepEqual(withTick(withTick(two, t("5", false)), t("6", false)), NO_TICKS);
});

test("lists opened last: three at most, and only addresses of ours", () => {
  const l = (href: string) => ({ href, name: "Runs", categoryKey: "event", look: { icon: null, hue: null }, line: "1 finished", follow: null });
  assert.equal(readOpened(JSON.stringify(["/l/a", "/l/b", "/l/c", "/l/d"].map(l))).length, 3);
  assert.deepEqual(readOpened(JSON.stringify([l("//elsewhere"), l("https://elsewhere"), { href: "/l/a" }, null])), []);
  assert.deepEqual([readOpened(null), readOpened("{"), readOpened("{}")], [[], [], []]);
});
