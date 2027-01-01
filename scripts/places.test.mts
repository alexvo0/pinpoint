import assert from "node:assert/strict";
import { test } from "node:test";
import { isAbout, readGeoapify, readNominatim, readPhoton, withoutKind } from "../src/lib/places.ts";

const row = (name: string, more = {}) => ({ osm_type: "node", osm_id: 251823631, lat: "52.3677", lon: "4.8955", category: "amenity", type: "restaurant", name, address: { road: "Nieuwe Doelenstraat", house_number: "20", city: "Amsterdam", country: "Netherlands", country_code: "nl" }, ...more });
const jaren = { name: "De Jaren", line: "Nieuwe Doelenstraat 20, Amsterdam, Netherlands", type: "restaurant", place: { lat: 52.3677, lng: 4.8955, country: "NL", city: "Amsterdam", address: "Nieuwe Doelenstraat 20", osm: "N251823631" } };

test("a place from Nominatim", () => {
  assert.deepEqual(readNominatim([row("De Jaren"), row("De Jaren")]), [jaren]);
  assert.deepEqual(readNominatim({ error: "x" }), []);
  assert.deepEqual(readNominatim([row("De Jaren", { lat: undefined })]), []);
});

test("an address, and a street, from Nominatim", () => {
  assert.equal(readNominatim([row("")])[0].name, "Nieuwe Doelenstraat 20");
  assert.equal(readNominatim([row("De Jaren", { category: "highway", type: "residential", address: { road: "De Jaren", village: "Vledder", country: "Netherlands", country_code: "nl" } })])[0].line, "Vledder, Netherlands");
});

test("the same place from Photon", () => {
  assert.deepEqual(readPhoton({ features: [{ geometry: { coordinates: [4.8955, 52.3677] }, properties: { name: "De Jaren", osm_key: "amenity", osm_value: "restaurant", osm_type: "N", osm_id: 251823631, street: "Nieuwe Doelenstraat", housenumber: "20", city: "Amsterdam", country: "Netherlands", countrycode: "NL" } }] }), [jaren]);
  assert.deepEqual(readPhoton(null), []);
});

test("what the map leaves out of a name", () => {
  assert.equal(withoutKind("Café de Jaren Amsterdam"), "de Jaren Amsterdam");
  assert.equal(withoutKind("Dishoom London"), null);
  assert.equal(withoutKind("The Bar"), null);
  assert.equal(isAbout("Cafe de Jaren", readNominatim([row("Tropicana Cafe")])), false);
  assert.equal(isAbout("Cafe de Jaren", [jaren]), true);
  assert.equal(isAbout("Cafe de Jaren", []), false);
});

test("a village says its state, so eight of one name stay apart", () => {
  const at = (state: string, more = {}) => ({ name: "Kirchberg", category: "boundary", type: "administrative", addresstype: "village", osm_type: "relation", osm_id: 1, lat: "47.4", lon: "12.3", address: { village: "Kirchberg", state, country: "Austria", country_code: "at" }, ...more });
  const found = readNominatim([at("Tyrol"), at("Styria"), at("Tyrol"), at("Tyrol", { name: "Kirchberg Church", category: "amenity", type: "place_of_worship", addresstype: "amenity" })]);
  assert.deepEqual(found.map((f) => [f.name, f.line, f.town]), [["Kirchberg", "Tyrol, Austria", true], ["Kirchberg", "Styria, Austria", true], ["Kirchberg Church", "Kirchberg, Austria", undefined]]);
});

test("places while typing, from Geoapify", () => {
  const at = { lat: 52.3677, lon: 4.8955, country: "Netherlands", country_code: "nl", city: "Amsterdam", state: "North Holland" };
  const cafe = readGeoapify({ results: [{ ...at, name: "De Jaren", street: "Nieuwe Doelenstraat", housenumber: "20", result_type: "amenity" }] })[0];
  assert.deepEqual([cafe.name, cafe.line, cafe.place.address, cafe.town], ["De Jaren", jaren.line, "Nieuwe Doelenstraat 20", undefined]);
  assert.equal(readGeoapify({ results: [{ ...at, street: "Damrak", housenumber: "8", result_type: "building" }] })[0].name, "Damrak 8");
  // A city is one, a country or a postcode is no place to add.
  assert.ok(readGeoapify({ results: [{ ...at, result_type: "city" }] })[0].town);
  assert.deepEqual(readGeoapify({ results: [{ ...at, result_type: "country" }, { ...at, result_type: "postcode" }] }), []);
  assert.deepEqual(readGeoapify({ error: "x" }), []);
});
