import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, doubleCases, type DoublesQueue, type DoubleThing } from "../src/lib/doubles.ts";

let n = 0;
const thing = (extra: Partial<DoubleThing> = {}): DoubleThing => ({
  id: String(++n), name: "Karting Del Sol", type: "karting_track", lat: 36.7, lng: -4.1, city: null, address: null, website: null,
  closed: false, country: "ES", facts: 1, by_hand: false, logs: 0, lists: 1, ...extra,
});
const queue = (things: DoubleThing[], pairs: [number, number, string?][], reports: Partial<DoublesQueue["reports"][number]>[] = []): DoublesQueue => ({
  total: pairs.length, things,
  pairs: pairs.map(([a, b, kept], i) => ({ id: `p${i}`, a: things[a].id, b: things[b].id, kept: kept ?? null })),
  reports: reports.map((r, i) => ({ id: `r${i}`, pair: null, entity: things[0].id, value: "x", note: null, at: "2026-12-24", who: null, ...r })),
});

test("the same name on the same address is one, a chain with a page per place is two", () => {
  const a = thing({ address: "Ctra. N-340, km 268", city: "Almayate" });
  assert.equal(compare(a, thing({ address: "N-340 km 268", lat: 36.72 })).verdict, null, "no street name to go by");
  assert.equal(compare(thing({ address: "Lemmon Dr 12500" }), thing({ address: "12500 Lemmon Drive", lat: 36.72 })).verdict, "one");
  const chain = (name: string, page: string, lat: number) => thing({ name, website: `https://www.team-sport.co.uk/${page}/`, address: `${page} lane 1`, lat });
  assert.equal(compare(chain("TeamSport", "docklands", 51.5), chain("TeamSport", "camden", 51.56)).verdict, "two");
});

test("a children's track and a social page never decide it", () => {
  const at = { address: "Kerkstraat 10" };
  assert.equal(compare(thing(at), thing({ ...at, name: "Karting Del Sol Mini" })).verdict, null);
  assert.equal(compare(thing({ website: "https://facebook.com/a" }), thing({ website: "https://facebook.com/b" })).website, false);
});

test("pairs that share a thing are one case, and what people logged stays", () => {
  const things = [thing({ address: "Kerkstraat 10" }), thing({ address: "Kerkstraat 10", logs: 2, lat: 36.71 }), thing({ address: "Dorpsweg 3", lat: 36.76 })];
  const [c, ...rest] = doubleCases(queue(things, [[0, 1], [1, 2]]));
  assert.equal(rest.length, 0);
  assert.equal(c.things[0].id, things[1].id);
  assert.equal(c.answer, null, "one of three is not sure");
  assert.deepEqual(c.same, [things[0].id], "only the sure one starts ticked");
  assert.ok(c.apart![0] < c.apart![1]);
});

test("reported rows come first, and one kept before is never filled in", () => {
  const same = { address: "Kerkstraat 10" };
  const things = [thing(same), thing(same), thing(same), thing(same), thing({ name: "Kart Team" })];
  const cases = doubleCases(queue(things, [[0, 1], [2, 3, "2026-12-24"]], [{ pair: "p1", entity: things[2].id }, { entity: things[4].id }, { entity: things[4].id }]));
  assert.deepEqual(cases.map((c) => [c.reports.length, c.answer, c.things.length]), [[1, null, 2], [2, null, 1], [0, "merge", 2]]);
  assert.equal(cases[0].kept, "2026-12-24");
  assert.equal(cases[1].apart, null);
});

test("of three, the two that somebody reported start ticked", () => {
  const things = [thing(), thing(), thing({ logs: 3 })];
  const [c] = doubleCases(queue(things, [[0, 1], [1, 2]], [{ pair: "p0", entity: things[0].id }]));
  assert.deepEqual([c.things.map((t) => t.id), c.same], [things.map((t) => t.id), [things[1].id]]);
});
