import assert from "node:assert/strict";
import { test } from "node:test";
import { isMuseum, museumLinks, museumsBundle, type MuseumFacts } from "../catalogues/museums.mts";
import type { EntityInput } from "../types.mts";
import type { Item } from "../wikidata.mts";

const item = (id: string, name: string, area: string, at = "Point(2.33 48.86)", extra: Record<string, string> = {}): Item => ({
  id, name, aliases: [],
  claims: Object.fromEntries(Object.entries({ P31: "QMuseum", P17: "Q142", P131: area, P625: at, ...extra }).map(([p, value]) => [p, [{ value, preferred: false }]])),
});
const facts = (items: Item[], extra: Partial<MuseumFacts> = {}): MuseumFacts => ({
  items: new Map(items.map((i) => [i.id, i])),
  known: new Map(items.map((i, n) => [i.id, 100 - n])),
  isoByCountry: new Map([["Q142", "FR"]]),
  names: new Map([["QMuseum", "art museum"], ["QCastle", "castle"], ["QDistrict", "1st arrondissement"], ["QParis", "Paris"], ["QLyon", "Lyon"]]),
  above: new Map([["QDistrict", ["QParis"]], ["QParis", []], ["QLyon", []]]),
  areaCities: new Map([["QLyon", { lat: 45.76, lng: 4.84 }]]),
  cities: [{ qid: "QParis", name: "Paris", lat: 48.857, lng: 2.35, countries: ["FR"], names: new Set(["Paris"]) }],
  offices: new Map(),
  handPicked: new Map(),
  ...extra,
});

test("a castle, church or ship with an exhibition is no museum, unless its name says so", () => {
  assert.equal(isMuseum("Louvre", ["art museum", "palace"]), false);
  assert.equal(isMuseum("Louvre Museum", ["art museum", "palace"]), true);
  assert.equal(isMuseum("Windsor Castle", ["museum", "castle"]), false);
  assert.equal(isMuseum("Rijksmuseum", ["national museum"]), true);
  assert.equal(isMuseum("Prado", ["art museum", "railway museum"]), true);
});

test("museums come best known first and are in the city that their area belongs to", () => {
  const built = museumsBundle(facts([item("Q1", "Orsay Museum", "QDistrict"), item("Q2", "Far Museum", "QDistrict", "Point(3.5 49.5)")]));
  assert.deepEqual(built.entities.map((e) => [e.name, e.rank, e.attributes.museum_type]), [["Orsay Museum", 1, "Art"], ["Far Museum", 2, "Art"]]);
  assert.deepEqual(built.cityOf, { Q1: "QParis" });
  assert.deepEqual(museumLinks(built).map((l) => [l.key, l.name, l.cities]), [["Q1", "Orsay Museum", ["QParis"]]]);
});

test("a city that the app doesn't know is added once it has two museums", () => {
  const lyon = (id: string) => item(id, `Museum ${id}`, "QLyon", "Point(4.84 45.76)");
  assert.deepEqual(museumsBundle(facts([lyon("Q1")])).newCities, []);
  const two = museumsBundle(facts([lyon("Q1"), lyon("Q2")]));
  assert.deepEqual(two.newCities.map((c) => [c.qid, c.name, c.country]), [["QLyon", "Lyon", "FR"]]);
  assert.deepEqual(two.cityOf, { Q1: "QLyon", Q2: "QLyon" });
});

test("a museum on a list picked by hand stays described as it is there", () => {
  const byHand: EntityInput = { qid: "Q1", importKey: "orsay", name: "Musée d'Orsay", lat: 48.86, lng: 2.33, aliases: [], attributes: { note: "x" }, countries: ["FR"], rank: 9 };
  const built = museumsBundle(facts([item("Q1", "Orsay Museum", "QDistrict")], { handPicked: new Map([["Q1", byHand]]) }));
  assert.deepEqual(built.entities, [{ ...byHand, rank: 1 }]);
  assert.deepEqual(built.cityOf, {});
});

test("a museum in Hong Kong is in Hong Kong, and one without a place on the map stands at its office", () => {
  const built = museumsBundle(facts([item("Q1", "M+ Museum", "QKowloon", "Point(114.16 22.3)"), item("Q2", "Tallinn Museum", "QLyon", "")], {
    above: new Map([["QKowloon", ["Q8646"]], ["Q8646", []], ["QLyon", []]]),
    offices: new Map([["Q2", { lat: 59.4, lng: 24.7 }]]),
  }));
  assert.deepEqual(built.entities.map((e) => [e.name, e.countries, e.lat]), [["M+ Museum", ["HK"], 22.3], ["Tallinn Museum", ["FR"], 59.4]]);
});
