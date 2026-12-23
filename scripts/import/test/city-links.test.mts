import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { linkPlaces, type CityLinks } from "../city-links.mts";

const LONDON = { qid: "Q84", name: "London", countries: ["GB"], lat: 51.5, lng: -0.12 };
const PARIS = { qid: "Q90", name: "Paris", countries: ["FR"], lat: 48.85, lng: 2.35 };
const KINGSTON = { qid: "Q34692", name: "Kingston", countries: ["JM"], lat: 18, lng: -76.8 };
const cities = [LONDON, PARIS, KINGSTON];

type Place = Parameters<typeof linkPlaces>[0][number];
const place = (key: string, list: string, extra: Partial<Place> = {}): Place => ({
  source: "wikidata", key, qid: key, name: key, list, at: { lat: 51.55, lng: -0.1 }, countries: ["GB"], attributes: {}, ...extra,
});
const linked = (places: Place[], areas: Record<string, string[]> = {}) =>
  Object.fromEntries(
    linkPlaces(places, cities, new Map(Object.entries(areas).map(([key, ids]) => [key, new Set(ids)]))).links.map((l) => [l.key, l.cities]),
  );

test("being near a city is not enough, and being in its area is not enough from far away", () => {
  const far = { lat: 51.9, lng: -0.1 };
  const places = [place("Q1", "stadiums"), place("Q2", "stadiums"), place("Q3", "stadiums", { at: far })];
  assert.deepEqual(linked(places, { Q1: ["Q84"], Q3: ["Q84"] }), { Q1: ["Q84"] });
});

test("our own town column decides, except for tracks", () => {
  const places = [
    place("Q1", "restaurants", { attributes: { city: "Chelsea, London" } }),
    place("Q2", "festivals", { attributes: { town: "Watford" } }),
    place("Q3", "race-tracks", { attributes: { town: "London" } }),
    place("Q4", "michelin-three-star", { attributes: { city: "Paris 8e" }, countries: ["FR"], at: PARIS }),
  ];
  assert.deepEqual(linked(places, { Q2: ["Q84"] }), { Q1: ["Q84"], Q4: ["Q90"] });
});

test("a large park has to be closer, and a namesake in another country does not count", () => {
  const edge = { lat: 51.62, lng: -0.12 };
  const places = [
    place("Q1", "national-parks", { at: edge }),
    place("Q2", "stadiums", { at: edge }),
    place("Q3", "festivals", { at: KINGSTON, attributes: { town: "Kingston" } }),
  ];
  assert.deepEqual(linked(places, { Q1: ["Q84"], Q2: ["Q84"] }), { Q2: ["Q84"] });
});

test("a rail journey is linked to the cities where it starts and ends", () => {
  const eurostar = place("rail/x", "rail-journeys", { countries: ["GB", "FR"], attributes: { from: "London Euston", to: "Paris" } });
  assert.deepEqual(linked([eurostar]), { "rail/x": ["Q84", "Q90"] });
});

test("the built file links the Johan Cruijff ArenA to Amsterdam, and Jerusalem to nothing", async () => {
  const { links } = JSON.parse(await readFile(path.join(import.meta.dirname, "../built/city-links.json"), "utf8")) as CityLinks;
  const citiesOf = (key: string) => links.find((link) => link.key === key)?.cities;
  assert.deepEqual(citiesOf("Q207109"), ["Q727"]);
  assert.deepEqual(citiesOf("1349"), ["Q727"]);
  assert.equal(new Set(links.map((link) => `${link.source} ${link.key}`)).size, links.length);
  assert.ok(!links.some((link) => link.cities.some((city) => ["Q1218", "Q212938"].includes(city))));
});

test("everything on a city list counts for the city, however far out", () => {
  const far = { lat: 51, lng: 0.5 };
  assert.deepEqual(linked([place("sight", "attractions-london", { at: far }), place("museum/amsterdam/cobra-museum", "museums-london")]), { sight: ["Q84"] });
});
