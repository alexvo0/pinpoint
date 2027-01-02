import assert from "node:assert/strict";
import { test } from "node:test";
import { orderLists, partsShown, prepare, SUBJECTS, type SearchRules, type Sought } from "../src/lib/search-order.ts";

// Which lists a search shows, and in which order. The names are those of our own lists.
const list = (id: string, name: string, more: Partial<Sought> = {}): Sought => ({ id, name, part: null, also: null, words: null, keys: [more.categoryKey ?? "climb", ...(more.under ? [more.under] : [])], themes: [], cityId: null, categoryKey: "climb", under: null, total: 50, ...more } as Sought);
const type = (of: Sought, id: string, name: string, part: string): Sought => list(of.id, name, { part, words: `${part},${of.name}`, type: { listId: of.id, id, can: true }, total: 30, categoryKey: of.categoryKey } as Partial<Sought>);

const WORDS = { climb: "cycling, bike", event: "race", sportive: "cycling, cyclosportive", museum: "museums", car: "cars", stadium: "venue" };
const cross = list("1", "Pro cyclocross races", { words: "veldrijden, cx", categoryKey: "event", under: "climb", total: 124, catalogue: true, start: 20 });
const superprestige = list("2", "Superprestige", { words: "cyclocross", partOf: "1", categoryKey: "event", under: "climb", total: 8 });
const worldcup = list("3", "Cyclocross World Cup", { short: "World Cup", partOf: "1", categoryKey: "event", under: "climb", total: 12 });
const sportives = list("4", "Sportives", { words: "cyclosportive", categoryKey: "event", under: "climb", total: 302, catalogue: true, start: 5 });
const climbs = list("5", "Cycling climbs", { total: 100, start: 2 });
const cars = list("6", "Cars", { categoryKey: "car", total: 900, catalogue: true, start: 1 });
const ferrari = type(cars, "1000000000001", "Ferrari cars", "Ferrari"), ford = type(cars, "1000000000002", "Ford cars", "Ford");
const museums = list("7", "Museums", { categoryKey: "museum", total: 9000, catalogue: true, start: 1 });
const london = list("8", "Top museums in London", { categoryKey: "museum", total: 25, cityId: "100" }), paris = list("9", "Top museums in Paris", { categoryKey: "museum", total: 25, cityId: "200" });
const ALL = [cross, superprestige, worldcup, sportives, climbs, cars, ferrari, ford, museums, london, paris];
const index = prepare(ALL, WORDS);
const find = (q: string, more: { cityId?: string | null; rules?: SearchRules } = {}) => orderLists(index, q, more);
const names = (q: string, more = {}) => find(q, more).first.map((g) => g.lead.name);

test("what Alex typed: the cyclocross races on top, with their series below them", () => {
  for (const q of ["cyclo", "cyclocross", "Cyclocross races"]) {
    const [top, ...rest] = find(q).first;
    assert.equal(top.lead.name, "Pro cyclocross races", q);
    assert.ok(rest.every((g) => g.lead.id !== "2" && g.lead.id !== "3"), "a part is no row of its own");
  }
  assert.deepEqual(find("cyclocross").first[0].parts.map((p) => p.l.name).sort(), ["Cyclocross World Cup", "Superprestige"]);
});

test("the bigger list stays first when the name of a part is typed, and that part shows", () => {
  const [top] = find("superprestige").first;
  assert.deepEqual([top.lead.name, top.hit, top.parts.map((p) => p.l.name), top.meant], ["Pro cyclocross races", null, ["Superprestige"], 1]);
  const [brand] = find("ferrari").first;
  assert.deepEqual([brand.lead.name, brand.parts[0].l.name], ["Cars", "Ferrari cars"]);
  assert.deepEqual(find("cars").first[0].parts, [], "a word of the whole list finds no brand");
});

test("name before category before hidden words, and a list about another city waits behind Show more", () => {
  assert.deepEqual(names("cycling").slice(0, 1), ["Cycling climbs"]);
  assert.deepEqual(names("museums"), ["Museums"]);
  assert.deepEqual(find("museums").later.map((g) => g.lead.name).sort(), ["Top museums in London", "Top museums in Paris"]);
  assert.ok(names("museums", { cityId: "100" }).includes("Top museums in London"));
  assert.equal(names("top museums in paris")[0], "Top museums in Paris");
});

test("the back-end goes before the rules, for that search only", () => {
  const rules: SearchRules = { museums: { first: "6", not: ["8"] }, cyclocross: { not: ["2"] } };
  assert.equal(names("Museums", { rules })[0], "Cars");
  assert.ok(![...find("museums", { rules, cityId: "100" }).first, ...find("museums", { rules }).later].some((g) => g.lead.id === "8"));
  assert.equal(names("museum", { rules })[0], "Museums");
  assert.deepEqual(find("cyclocross", { rules }).first[0].parts.map((p) => p.l.id), ["3"]);
  assert.ok(names("constructor", { rules }).length === 0);
});

test("how many parts show", () => {
  assert.equal(SUBJECTS, 6);
  assert.deepEqual([partsShown(0, 1, 0), partsShown(0, 3, 0), partsShown(0, 9, 0), partsShown(1, 9, 0), partsShown(1, 9, 4)], [1, 3, 2, 0, 2]);
});
