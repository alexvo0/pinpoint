import assert from "node:assert/strict";
import { test } from "node:test";
import { addressTries, otherHouse } from "../src/lib/address.ts";

test("an address as a map gives it becomes what two maps agree on", () => {
  for (const [typed, first] of [
    ["70 E Garfield Blvd, Chicago, IL 60615, United States", "70 Garfield Chicago"],
    ["70 E Garfield Blvd, Chicago, IL 60615", "70 Garfield Chicago"],
    ["70 East Garfield Boulevard, Chicago, Illinois, USA", "70 Garfield Chicago"],
    ["70 E Garfield Blvd Chicago IL 60615", "70 Garfield Chicago"],
    ["70 E Garfield Blvd Chicago IL 60615 United States", "70 Garfield Chicago"],
    ["70 E Garfield Blvd", "70 Garfield"],
    ["Muntplein 9, 1012 WR Amsterdam, Netherlands", "9 Muntplein Amsterdam"],
    ["Damrak 8 1012 LG Amsterdam", "8 Damrak Amsterdam"],
    ["12 Rue de la Paix, 75002 Paris, France", "12 Rue de la Paix Paris"],
    ["Via Garibaldi, 9, 38056 Levico Terme TN, Italy", "9 Via Garibaldi Levico Terme"],
    ["Friedrichstraße 141, 10117 Berlin, Deutschland", "141 Friedrich Berlin"],
    ["15 West St, Tavistock PL19 8AN, UK", "15 West Tavistock"],
    ["1200 NW 5th St, Suite 20, Miami, FL 33136, USA", "1200 5th Miami"],
  ] as const) assert.equal(addressTries(typed)[0], first, typed);
});
test("the name before an address is tried too, and then the street", () => {
  assert.deepEqual(addressTries("Rijksmuseum, Museumstraat 1, 1071 XX Amsterdam"), ["1 Museumstraat Amsterdam", "Rijksmuseum Amsterdam", "Rijksmuseum", "Museumstraat Amsterdam"]);
  assert.deepEqual(addressTries("72 E Garfield Blvd, Chicago, IL 60615"), ["72 Garfield Chicago", "Garfield Chicago"]);
});
test("what is no address stays as it is", () => {
  for (const typed of ["", "chicago", "Apollo 11", "Paris, Texas", "museum of modern art", "Blade Runner 2049", "amsterdam, netherlands"]) assert.deepEqual(addressTries(typed), [], typed);
});
test("another house in the same street is no answer", () => {
  assert.equal(otherHouse("70 Garfield Chicago", "McDonald's Chicago, 170 E Garfield"), true);
  assert.equal(otherHouse("70 Garfield Chicago", "McDonald's Chicago, 70 E Garfield"), false);
  assert.equal(otherHouse("70 Garfield Chicago", "McDonald's Chicago, Washington Park"), false);
  assert.equal(otherHouse("Garfield Chicago", "170 E Garfield"), false);
});
