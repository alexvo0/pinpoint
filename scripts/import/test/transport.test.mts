import assert from "node:assert/strict";
import { test } from "node:test";
import { isTrack, kartingBundle, withoutDoubles, type Candidate } from "../catalogues/karting.mts";
import { airlinesBundle, airportsBundle } from "../catalogues/transport.mts";

const place = (id: string, name: string, type: string, extra: Partial<Candidate> = {}): Candidate => ({
  id, names: { primary: name }, taxonomy: { primary: type }, confidence: 0.9, addresses: [{ country: "NL", locality: "Utrecht" }],
  websites: null, operating_status: "open", bbox: { xmin: 5, ymin: 52 }, ...extra,
});

test("tracks are kept, shops and leagues with kart in the name are not", () => {
  assert.ok(isTrack(place("a", "City Kart", "go_kart_track")));
  assert.ok(isTrack(place("b", "Kenilworth Karting", "park")));
  assert.ok(!isTrack(place("c", "Kart Shop London", "go_kart_club")));
  assert.ok(!isTrack(place("d", "FAT Karting League", "sport_league")));
  assert.ok(!isTrack(place("e", "Cathy Hill", "go_kart_club")));
});

test("one track per spot and per website close by", () => {
  const web = { websites: ["https://www.track.nl/x"] };
  const rows = [
    place("a", "Track Karting", "go_kart_track", web),
    place("b", "Track Karting hall", "go_kart_track", { confidence: 0.6 }),
    place("c", "Track Karting 2", "go_kart_track", { ...web, bbox: { xmin: 5.02, ymin: 52 } }),
    place("d", "Track Karting far", "go_kart_track", { ...web, bbox: { xmin: 5.5, ymin: 52 } }),
  ];
  assert.deepEqual(withoutDoubles(rows).map((r) => r.id), ["a", "d"]);
});

test("a closed track stays on the list, marked closed", () => {
  const bundle = kartingBundle([place("a", "Old Karting", "go_kart_track", { operating_status: "permanently_closed" })], [], "r");
  assert.equal(bundle.entities[0].attributes.closed, "yes");
});

test("airports: scheduled large and medium ones, plus closed ones by hand", () => {
  const row = { ident: "EHAM", type: "large_airport", scheduled_service: "yes", iata_code: "AMS", name: "Schiphol",
    latitude_deg: "52.3", longitude_deg: "4.76", municipality: "Amsterdam", iso_country: "NL" };
  const bundle = airportsBundle([row, { ...row, ident: "X", type: "small_airport" }],
    [{ Name: "Tegel", IATA: "TXL", City: "Berlin", Country: "DE", Closed: "2020", Latitude: "52.5", Longitude: "13.2" }]);
  assert.deepEqual(bundle.entities.map((e) => [e.importKey, e.attributes.closed]), [["EHAM", undefined], ["closed/TXL", "2020"]]);
});

test("airlines: cargo left out, ended ones marked, hand rows win", () => {
  const row = (a: string, name: string, end = "") => ({ a, aLabel: name, iata: "XX", iso: "NL", country: "Q55", end });
  const bundle = airlinesBundle(
    [row("Q1", "Flying"), row("Q2", "Gone", "2019-05-01T00:00:00Z"), row("Q3", "Freight"), row("Q4", "Mango")],
    new Set(["Q3"]), new Set(), [{ Name: "Mango", Wikidata: "Q4", IATA: "JE", Country: "ZA", Closed: "2021" }],
  );
  assert.deepEqual(bundle.entities.map((e) => [e.name, e.attributes.closed]), [["Flying", undefined], ["Gone", "2019"], ["Mango", "2021"]]);
});
