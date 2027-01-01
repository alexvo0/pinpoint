import assert from "node:assert/strict";
import { test } from "node:test";
import { cityBy, plainTown, townOf, type Area } from "../town-of.mts";

const kinds = { settlements: new Set(["town"]), municipalities: new Set(["gemeente"]), parts: new Set(["quarter"]) };
const areas = new Map<string, Area>([
  ["wijk", { name: "Les Corts", kinds: ["town", "quarter"], up: ["stad"] }],
  ["stad", { name: "Barcelona", kinds: ["town"], up: ["land"] }],
  ["dorp", { name: "Kaatsheuvel", kinds: ["town"], up: ["gem"] }],
  ["gem", { name: "Loon op Zand Municipality", kinds: ["gemeente"], up: ["land"] }],
  ["land", { name: "Netherlands", kinds: ["country"], up: [] }],
  ["weg", { name: "Oud", kinds: ["town"], up: ["gem"], ended: true }],
]);

test("the nearest town going up, never a part of one or a wider area", () => {
  assert.equal(townOf(["wijk"], areas, kinds), "Barcelona");
  assert.equal(townOf(["dorp", "gem"], areas, kinds), "Kaatsheuvel");
  assert.equal(townOf(["weg"], areas, kinds), "Loon op Zand");
  assert.equal(townOf(["land"], areas, kinds), null);
  assert.equal(townOf(["dorp", "stad"], areas, kinds), null, "two at once: nobody knows which");
});

test("a county or a canton is no town, whatever its kind says", () => {
  const wide = new Map<string, Area>([["a", { name: "Fulton County", kinds: ["gemeente"], up: ["b"] }], ["b", { name: "Atlanta", kinds: ["town"], up: [] }], ["c", { name: "Canton", kinds: ["town"], up: [] }]]);
  assert.equal(townOf(["a"], wide, kinds), "Atlanta");
  assert.equal(townOf(["c"], wide, kinds), "Canton");
});

test("a municipality is called as the town", () => {
  assert.equal(plainTown("City of South Perth"), "South Perth");
  assert.equal(plainTown("Sevnica Municipality"), "Sevnica");
  assert.equal(plainTown("Hershey, Pennsylvania"), "Hershey");
  assert.equal(plainTown("Kansas City"), "Kansas City");
  assert.equal(plainTown("Cape Town"), "Cape Town");
  assert.equal(plainTown("La Plata Partido"), "La Plata");
  assert.equal(plainTown("Washington, D.C."), "Washington, D.C.");
  assert.equal(plainTown("City of Cape Town Metropolitan Municipality"), "Cape Town");
});

test("without an area: named in the description, else right there", () => {
  const at = (name: string, lat: number, lng: number, country = "AU") => ({ name, lat, lng, country });
  const cities = [at("Perth", -31.95, 115.86), at("South Perth", -31.98, 115.86), at("Bunbury", -33.33, 115.64), at("Perth", 56.4, -3.43, "GB")];
  const zoo = { qid: "Q1", ...at("The Zoo", -32.02, 115.86) };
  assert.equal(cityBy(zoo, "zoo in Perth, Australia", cities), "Perth");
  assert.equal(cityBy(zoo, "zoo in South Perth", cities), "South Perth");
  assert.equal(cityBy(zoo, "zoo in Bunbury", cities), null, "too far away to be it");
  assert.equal(cityBy(zoo, "zoo", cities), null, "close by is not enough");
  assert.equal(cityBy({ ...zoo, lat: -31.981 }, "zoo", cities), "South Perth");
});
