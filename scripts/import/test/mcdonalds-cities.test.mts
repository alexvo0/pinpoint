import assert from "node:assert/strict";
import { test } from "node:test";
import { matchCities, type Candidate } from "../mcdonalds-cities.mts";
import type { Bundle, EntityInput } from "../types.mts";

const classes = {
  settlements: new Set(["town", "suburb"]),
  municipalities: new Set(["municipality", "Q5327704"]),
  districts: new Set(["suburb"]),
};
const place = (item: string, name: string, extra: Partial<Candidate> = {}): Candidate => ({
  item, name, country: "NL", point: "Point(4.9 52.37)", class: "town", links: 10, ...extra,
});
const restaurant = (importKey: string, city: string, extra: Partial<EntityInput> = {}): EntityInput => ({
  qid: null, importKey, name: "McDonald's", lat: 52.37, lng: 4.9, aliases: [], attributes: { city }, countries: ["NL"], ...extra,
});
const match = (entities: EntityInput[], candidates: Candidate[]) => matchCities({ entities } as Bundle, candidates, classes);

test("a restaurant goes to the city its address names, not the municipality or a station", () => {
  const { restaurants, cities } = match(
    [restaurant("a", "Amsterdam")],
    [
      place("Q9899", "Amsterdam", { class: "municipality", links: 500 }),
      place("Q1", "Amsterdam", { class: "station", links: 900 }),
      place("Q2", "Amsterdam", { class: "suburb", links: 900 }),
      place("Q727", "Amsterdam"),
    ],
  );
  assert.deepEqual(restaurants, { a: "Q727" });
  assert.deepEqual(cities.map((city) => city.qid), ["Q727"]);
});

test("a city of the same name far away or in another country is no match", () => {
  const { restaurants, review } = match(
    [restaurant("a", "Bergen")],
    [place("Q3", "Bergen", { point: "Point(6 51.6)" }), place("Q4", "Bergen", { country: "NO" })],
  );
  assert.deepEqual(restaurants, {});
  assert.deepEqual(review, ["NL Bergen: no city found for 1"]);
});

test("two names for one city give one city, and Tokyo's wards all give Tokyo", () => {
  const tokyo = { country: "JP", point: "Point(139.7 35.69)" };
  const { restaurants, cities } = match(
    [
      restaurant("a", "Den Haag"),
      restaurant("b", "'s-Gravenhage"),
      restaurant("c", "新宿区", { countries: ["JP"], lat: 35.69, lng: 139.7 }),
    ],
    [place("Q36600", "Den Haag"), place("Q36600", "'s-Gravenhage"), place("Q179645", "新宿区", { ...tokyo, class: "Q5327704" })],
  );
  assert.deepEqual(restaurants, { a: "Q36600", b: "Q36600", c: "Q1490" });
  assert.deepEqual(cities.map((city) => [city.qid, [...city.names]]), [["Q36600", ["Den Haag", "'s-Gravenhage"]]]);
});
