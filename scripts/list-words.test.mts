import assert from "node:assert/strict";
import { test } from "node:test";
import { findLists, indexLists, type Wordy } from "../src/lib/list-words.ts";

const list = (name: string, key: string, more: Partial<Wordy> = {}): Wordy => ({ id: name, name, keys: [key], themes: [], words: null, cityId: null, ...more });
const index = indexLists([
  list("F1 circuits", "race_track", { words: "formula 1, grand prix", themes: ["Sports"] }),
  list("Race tracks", "race_track", { themes: ["Sports"] }),
  list("Best Picture winners", "film", { words: "oscars" }),
  list("Top museums in Amsterdam", "museum", { cityId: "1" }), list("Top museums in London", "museum", { cityId: "2" }), list("Museums", "museum"),
  list("Top attractions in Cape Town", "wonder", { cityId: "3" }),
  list("Capital cities", "city"), list("Football stadiums", "stadium"),
], { race_track: "racing, circuits", film: "movies, cinema", museum: "galleries, things to do", wonder: "sights, things to do", stadium: "soccer", city: "capitals" });
const names = (q: string, o = {}) => findLists(index, q, o).map((x) => x.l.name);

test("a list is found by its name, its own words, its category and its theme", () => {
  assert.deepEqual(names("formula 1"), ["F1 circuits"]);
  assert.deepEqual(names("Oscars"), ["Best Picture winners"]);
  assert.deepEqual(names("movies"), ["Best Picture winners"]);
  assert.deepEqual(names("sports").sort(), ["F1 circuits", "Race tracks"]);
  assert.deepEqual(names("things to do in cape town"), ["Top attractions in Cape Town"]);
});

test("one or more, and half a word", () => {
  assert.deepEqual(names("movie"), ["Best Picture winners"]);
  assert.equal(names("gallery in london")[0], "Top museums in London");
  assert.deepEqual(names("foot"), ["Football stadiums"]);
  assert.equal(findLists(index, "foot")[0].whole, false);
  assert.equal(findLists(index, "soccer")[0].whole, true);
});

test("every word has to fit, so a thing is not hidden below lists", () => {
  assert.deepEqual(names("museum of the moving image"), []);
  assert.deepEqual(names("coffee"), []);
  assert.deepEqual(names("in the"), []);
  assert.deepEqual(names("a"), []);
});

test("the city you are in goes first among equals", () => {
  assert.equal(names("top museums", { cityId: "2" })[0], "Top museums in London");
  assert.equal(names("museums near me", { cityId: "1" })[0], "Top museums in Amsterdam");
});

test("when nothing is found: typing mistakes, and some of the words", () => {
  const loose = { loose: true };
  assert.deepEqual(names("formla 1", loose), ["F1 circuits"]);
  assert.equal(names("musuem", loose)[0], "Museums");
  assert.deepEqual(names("european capitals", loose), ["Capital cities"]);
  // Only a word of its name says too little.
  assert.deepEqual(names("cape cod", loose), []);
});

test("a part by type is found by its own name, never by that of its list alone", () => {
  const cars = indexLists([
    list("Cars", "car"), list("Race tracks", "race_track"),
    list("Ferrari cars", "car", { words: "Ferrari, Cars", part: "Ferrari" }), list("Ford cars", "car", { words: "Ford, Cars", part: "Ford" }),
    list("Art museums", "museum", { words: "Art, Museums", part: "Art" }), list("Museums", "museum"),
    list("Indoor karting tracks", "karting_track", { words: "Indoor, Karting tracks", part: "Indoor" }),
  ], { car: "supercars", museum: "galleries" });
  const find = (q: string, o = {}) => findLists(cars, q, o).map((x) => x.l.name);
  assert.deepEqual(find("ferrari"), ["Ferrari cars"]);
  assert.deepEqual(find("ferr"), ["Ferrari cars"]);
  assert.deepEqual(find("ferarri", { loose: true }), ["Ferrari cars"]);
  assert.deepEqual(find("ferrari cars"), ["Ferrari cars"]);
  assert.deepEqual(find("cars"), ["Cars"]);
  assert.deepEqual(find("supercars"), ["Cars"]);
  assert.deepEqual(find("art museums"), ["Art museums"]);
  assert.deepEqual(find("museums"), ["Museums"]);
  assert.deepEqual(find("indoor karting"), ["Indoor karting tracks"]);
});

test("the name of somebody's own list is not read as a typing mistake", () => {
  const planes = indexLists([list("Plane types", "plane_type"), list("Capital cities", "city")], { plane_type: "planes, aircraft", city: "capitals" });
  const find = (q: string, o = {}) => findLists(planes, q, { loose: true, ...o }).map((x) => x.l.name);
  assert.deepEqual(find("50 famous places"), ["Plane types"]);
  assert.deepEqual(find("50 famous places", { mistakes: false }), []);
  assert.deepEqual(find("european capitals", { mistakes: false }), ["Capital cities"]);
});
