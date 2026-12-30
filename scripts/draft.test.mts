import assert from "node:assert/strict";
import { test } from "node:test";
import { packDraft, unpackDraft } from "../src/components/start/draft.ts";

const draft = { themes: [1, 3], lists: ["12", "40"], types: { "40": ["1000000000001"] }, ticks: { "77": "12", "78": "12", q123: "40" }, titles: { q123: { name: "Amélie & co", type: "film", about: null }, q9: { name: "not ticked", type: "film", about: null } }, own: { name: "Best cafés ☕", items: [{ name: "Café de Jaren", on: true }] }, save: true };

test("what somebody chose comes back out of the address, never with the order to save it", () => {
  const back = unpackDraft(packDraft(draft as never))!;
  assert.deepEqual(back, { ...draft, titles: { q123: draft.titles.q123 }, save: false });
  assert.match(packDraft(draft as never), /^[\w-]+$/);
});

test("an address that somebody made up gives nothing strange", () => {
  assert.equal(unpackDraft("%%%"), null);
  const odd = unpackDraft(btoa(JSON.stringify({ themes: ["x", 2], lists: [3, "4"], ticks: { "4": "1.<b>.2" }, own: { name: 5 }, save: true })))!;
  assert.deepEqual([odd.themes, odd.lists, odd.ticks, odd.own, odd.save], [[2], ["4"], { "1": "4", "2": "4" }, null, false]);
});
