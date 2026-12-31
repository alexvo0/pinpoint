import assert from "node:assert/strict";
import { test } from "node:test";
import { branchName, officialNames, type Official } from "../branch-names.mts";
import { clearTrackNames } from "../track-names.mts";
import type { EntityInput } from "../types.mts";

const thing = (importKey: string, name: string, city: string, country = "GB", more: Partial<EntityInput> = {}, address = ""): EntityInput =>
  ({ qid: null, importKey, name, lat: 51.5, lng: -0.08, aliases: [], attributes: { city, address }, countries: [country], ...more });
const theirs = (name: string, more: Partial<Official> = {}): Official => ({ country: "GB", name, address: "", lat: 51.5001, lng: -0.08, ...more });

test("the name of a branch is as people say it, without the town and the codes of the chain", () => {
  assert.equal(branchName("LIVERPOOL STREET", "London", "GB"), "Liverpool Street");
  assert.equal(branchName("NEWTON ABBOT - THE GRANDSTAND", "Newton Abbot", "GB"), "The Grandstand");
  assert.equal(branchName("Almere Centrum", "Almere", "NL"), "Almere Centrum");
  assert.equal(branchName("Bath 2", "Bath", "GB"), null);
});

test("a McDonald's gets the official name on its spot, never one from further away", () => {
  const place = thing("a", "McDonald's", "London", "GB", {}, "Unit 25 The Concourse");
  assert.deepEqual(officialNames([place], [theirs("LIVERPOOL STREET")]), { a: "Liverpool Street" });
  assert.equal(officialNames([place], [theirs("Strand", { lat: 51.51 })]).a === "Strand", false);
});

test("two of one name in one town keep their street, and so does a country with only streets", () => {
  const two = [thing("a", "McDonald's", "Leeds", "GB", {}, "1 High St"), thing("b", "McDonald's", "Leeds", "GB", { lat: 51.6 }, "2 Low St")];
  assert.deepEqual(officialNames(two, [theirs("Kirkgate"), theirs("Kirkgate", { lat: 51.6 })]), {});
  assert.deepEqual(officialNames([thing("a", "McDonald's", "Bonn", "DE", {}, "Marktplatz 1")], [theirs("Bonn Markt", { country: "DE" })]), {});
});

test("tracks of one name get their town, one that stands alone doesn't", () => {
  const names = clearTrackNames([thing("a", "Super Karts", "SLOUGH"), thing("b", "Super Karts", "Cali", "CO"), thing("c", "City Kart", "Paris", "FR"), thing("d", "Karting", "L'AQUILA", "IT")], []).map((e) => e.name);
  assert.deepEqual(names, ["Super Karts Slough", "Super Karts Cali", "City Kart", "Karting L'Aquila"]);
});

test("a name by hand goes first, and the old one stays findable", () => {
  const [track, other] = clearTrackNames([thing("a", "Sykart Indoor Racing Center", "Tukwila", "US"), thing("b", "K1 Speed", "Austin", "US")], [{ Key: "a", Name: "K1 Speed Seattle Tukwila" }, { Key: "b", Name: "K1 Speed Austin" }]);
  assert.equal(track.name, "K1 Speed Seattle Tukwila");
  assert.deepEqual(track.aliases, ["Sykart Indoor Racing Center"]);
  assert.deepEqual([other.name, other.aliases], ["K1 Speed Austin", []]);
});
