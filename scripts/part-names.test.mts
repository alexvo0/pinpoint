import assert from "node:assert/strict";
import { test } from "node:test";
import { followedName } from "../src/lib/list-parts.ts";

const place = (name: string) => ({ name, own: null, fact: null }), type = (name: string, own: string | null) => ({ name, own, fact: `make:${name.toLowerCase()}` });

test("a part is called as a list", () => {
  assert.equal(followedName("Cars", [type("Ferrari", "Ferrari cars")]), "Ferrari cars");
  assert.equal(followedName("Museums", [place("Amsterdam")]), "Museums in Amsterdam");
  assert.equal(followedName("McDonald's", [place("Netherlands")]), "McDonald's in the Netherlands");
  assert.equal(followedName("Museums", [place("United States")]), "Museums in the United States");
  assert.equal(followedName("Museums", [place("The Hague")]), "Museums in The Hague");
  assert.equal(followedName("Museums", [place("Niger")]), "Museums in Niger");
});

test("several parts, a type without a name of its own, and a list that says where already", () => {
  assert.equal(followedName("Museums", [place("Paris"), place("Netherlands")]), "Museums in Paris and the Netherlands");
  assert.equal(followedName("Cars", [type("Ferrari", "Ferrari cars"), type("Ford", "Ford cars")]), "Cars, Ferrari and Ford");
  assert.equal(followedName("Cars", [type("Ferrari", null), type("Ford", null), type("Fiat", null)]), "Cars, 3 parts");
  assert.equal(followedName("Karting tracks", [type("Outdoor", null)]), "Karting tracks, Outdoor");
  assert.equal(followedName("Climbs in Europe", [place("France")]), "Climbs in Europe, France");
  assert.equal(followedName("Cars", null), "Cars");
});
