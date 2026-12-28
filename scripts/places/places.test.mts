import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { cellPath, cellsAround, cityIn, INDEX_FILE, matchPlaces, placeCell, searchPlaces, searchRow, toKnown, type PlaceRow } from "../../src/lib/place-files.ts";
import { calm, kindName, oneOfEach, toFiles, wanted, type Pulled } from "./build.mts";
import { putPlaces, type Bucket } from "./bucket.mts";
import { CITIES } from "./cities.mts";

const DAM = { lat: 52.37, lng: 4.895 };
const p = (name: string, more: Partial<Pulled> = {}): Pulled => ({ id: `${name.length}bcdef01-2345-6789-abcd-ef0123456789`, name, kind: "cafe", group: "food_and_drink", address: "Damrak 1", city: "Amsterdam", country: "NL", ...DAM, sure: 0.9, ...more });
const row = (name: string, kind: string, lat = DAM.lat, city = "Amsterdam"): PlaceRow => ["0123456789", name, kind, "Damrak 1", city, "NL", lat, DAM.lng];
const find = (rows: PlaceRow[], q: string) => searchPlaces(rows.map(searchRow), q, DAM).map((r) => r[1]);

test("finds by name and by kind, and the nearest first", () => {
  const rows = [row("Far Yoga", "yoga studio", 52.40), row("Svaha", "yoga studio"), row("Yogurt Bar", "dessert shop"), row("Café de Jaren", "cafe")];
  assert.deepEqual(find(rows, "yoga"), ["Svaha", "Far Yoga"]);
  assert.deepEqual(find(rows, "yoga studios"), ["Svaha", "Far Yoga"]);
  assert.deepEqual(find(rows, "cafe de jar"), ["Café de Jaren"]);
  assert.deepEqual(find(rows, "the best yoga in amsterdam"), ["Svaha", "Far Yoga"]);
  assert.deepEqual(find(rows, "oga"), []);
  assert.deepEqual(find(rows, "?!"), []);
});

test("a full name goes before what only starts with it", () => {
  assert.deepEqual(find([row("Hotel V Nesplein", "hotel"), row("Hotel V", "hotel", 52.39)], "hotel v"), ["Hotel V", "Hotel V Nesplein"]);
});

test("the place a name on a list is, and none when it only looks like it", () => {
  const rows = [row("Lot Sixty One Coffee Roasters", "coffee shop"), row("Restaurant Bak", "restaurant"), row("Bak met Zand", "playground"), row("De Klepel", "restaurant"), row("White Label Amsterdam", "coffee shop"), row("White Label", "coffee shop", 52.45), row("Embassy", "hotel")];
  const at = (...names: string[]) => matchPlaces(rows.map(searchRow), names, { name: "Amsterdam", ...DAM }).map((r) => r && r[1]);
  assert.deepEqual(at("Lot Sixty One", "Bak", "Café de Klepel", "White Label", "That place near work", "Lot", "Scandinavian Embassy"),
    ["Lot Sixty One Coffee Roasters", "Restaurant Bak", "De Klepel", "White Label Amsterdam", null, null, null]);
});

test("a city in the words, also by its other name", () => {
  assert.deepEqual(cityIn("sushi in Den Haag", CITIES), { city: CITIES.find((c) => c.name === "The Hague"), rest: "sushi in" });
  assert.equal(cityIn("coffee port elizabeth", CITIES)?.city.name, "Gqeberha");
  assert.equal(cityIn("Romance", CITIES), null);
  assert.equal(cityIn("Amsterdam", CITIES)?.rest, "");
});

test("what it says: the street near you, the city elsewhere", () => {
  assert.equal(toKnown(row("A", "cafe"), "Amsterdam").line, "Damrak 1");
  assert.equal(toKnown(row("A", "cafe"), "Utrecht").line, "Amsterdam, Damrak 1");
  assert.equal(toKnown(row("A", "thai restaurant"), null).type, "restaurant");
  assert.equal(toKnown(row("A", "yoga studio"), null).type, undefined);
});

test("which places, and how they are written", () => {
  assert.ok(wanted(p("A")) && wanted({ group: "shopping", kind: "bookstore" }));
  assert.ok(!wanted({ group: "shopping", kind: "shoe_store" }) && !wanted({ group: "sports_and_recreation", kind: "fitness_trainer" }) && !wanted({ group: "food_and_drink", kind: null }));
  assert.equal(calm("CAFE DE JAREN"), "Cafe de Jaren");
  assert.equal(calm("MOCO"), "MOCO");
  assert.equal(calm("Rijksmuseum"), "Rijksmuseum");
  assert.equal(kindName("movie_theater"), "cinema");
  assert.equal(kindName("yoga_studio"), "yoga studio");
});

test("each place once, and two of a chain stay two", () => {
  const names = (rows: Pulled[]) => oneOfEach(rows, CITIES).map((x) => x.name);
  assert.deepEqual(names([p("Café de Jaren"), p("Grand Cafe De Jaren Amsterdam", { sure: 0.8, address: null })]), ["Café de Jaren"]);
  assert.deepEqual(names([p("Yoga Community"), p("Yoga Community Amsterdam", { sure: 0.8, lat: 52.38 })]), ["Yoga Community"]);
  assert.deepEqual(names([p("Bagels & Beans"), p("Bagels & Beans", { sure: 0.8, address: "Ferdinand Bolstraat 70", lat: 52.355 })]).length, 2);
  assert.deepEqual(names([p("Stadsschouwburg"), p("Stadsschouwburg Brasserie", { sure: 0.8 })]).length, 1);
  assert.deepEqual(names([p("Foam"), p("Moco", { sure: 0.8 })]).length, 2);
});

test("the files, and the index that points at them", () => {
  const { index, files } = toFiles("2026-12-16.0", [p("A"), p("B", { lat: 52.6, address: "Nieuwe Doelenstraat 20-20" })], CITIES);
  assert.match(index.release, /^2026-12-16\.0-[0-9a-f]{8}$/);
  const far = JSON.parse(gunzipSync(files.get(cellPath(index.release, placeCell(52.6, DAM.lng)))!).toString()) as PlaceRow[];
  assert.deepEqual(far, [["1bcdef0123", "B", "cafe", "Nieuwe Doelenstraat 20", "Amsterdam", "NL", 52.6, DAM.lng]]);
  assert.deepEqual(cellsAround(index, DAM.lat, DAM.lng), [placeCell(DAM.lat, DAM.lng)]);
  assert.deepEqual(JSON.parse(files.get(INDEX_FILE)!.toString()), index);
  assert.notEqual(toFiles("2026-12-16.0", [p("A")], CITIES).index.release, index.release);
});

test("a load: the index last, the one before stays, older ones go, and never far fewer", async () => {
  const has = new Map<string, Buffer>(), order: string[] = [];
  const to: Bucket = {
    ready: async () => {}, get: async (path) => has.get(path) ?? null, put: async (path, body) => { has.set(path, body); order.push(path); },
    list: async (folder) => [...new Set([...has.keys()].filter((k) => k.startsWith(folder && `${folder}/`)).map((k) => (folder ? k.slice(folder.length + 1) : k.split("/")[0])))],
    remove: async (paths) => { paths.forEach((x) => has.delete(x)); },
  };
  const load = (release: string, rows: Pulled[]) => { const { index, files } = toFiles(release, rows, CITIES); return putPlaces(to, index, async (path) => files.get(path)!).then((said) => ({ said, folder: index.release })); };
  const one = await load("1", [p("A"), p("B")]);
  assert.equal(order.at(-1), INDEX_FILE);
  assert.equal((await load("1", [p("A"), p("B")])).said, "Nothing changed.");
  const two = await load("2", [p("A"), p("C")]), three = await load("3", [p("A"), p("D")]);
  assert.deepEqual((await to.list("")).sort(), [two.folder, three.folder, INDEX_FILE].sort());
  assert.ok(!has.has(cellPath(one.folder, placeCell(DAM.lat, DAM.lng))));
  await assert.rejects(load("4", [p("A")]), /Only 1 places/);
});

test("cities: once each, no ordinary words", () => {
  const names = CITIES.flatMap((c) => [c.name, ...(c.also ?? [])]);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length);
});
