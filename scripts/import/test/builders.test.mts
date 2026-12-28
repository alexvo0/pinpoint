import assert from "node:assert/strict";
import { test } from "node:test";
import { capitalsBundle } from "../catalogues/capitals.mts";
import { closedDate, CURATED_BUILDERS, parseGenerations } from "../catalogues/curated.mts";
import { cleanBranches, type Candidate } from "../catalogues/mcdonalds.mts";
import { nationalParksBundle } from "../catalogues/national-parks.mts";
import { f1CircuitsBundle, raceTracksBundle } from "../catalogues/race-tracks.mts";
import { stadiumsBundle } from "../catalogues/stadiums.mts";
import type { F1Data } from "../f1db.mts";
import { validateBundle } from "../validate.mts";
import { toItems, values, type Claim, type Item } from "../wikidata.mts";

const now = (...texts: string[]): Claim[] => texts.map((value) => ({ value, preferred: false }));
const item = (id: string, name: string | null, claims: Record<string, Claim[]> = {}): Item => ({
  id,
  name,
  aliases: [],
  claims,
});
const mapOf = (...items: Item[]) => new Map(items.map((i) => [i.id, i]));

test("rows become items: old claims dropped, preferred values win, English name first", () => {
  const rank = (name: string) => `http://wikiba.se/ontology#${name}Rank`;
  const row = (value: string, r = "Normal", ended = "false") => ({ item: "Q1", property: "P36", value, rank: rank(r), ended });
  const [result] = toItems(
    [
      { item: "Q1", kind: "label", text: "Neutral", lang: "mul" },
      { item: "Q1", kind: "label", text: "English", lang: "en" },
      { item: "Q1", kind: "alias", text: "english", lang: "en" },
      { item: "Q1", kind: "alias", text: "Other", lang: "en" },
      { item: "Q1", kind: "alias", text: "\u041f\u0430\u0440\u043a", lang: "mul" },
    ],
    [row("Q10", "Normal", "true"), row("Q11", "Deprecated"), row("Q12"), row("Q13", "Preferred")],
  );
  assert.equal(result.name, "English");
  assert.deepEqual(result.aliases, ["Other", "Neutral"]);
  assert.deepEqual(result.claims.P36.map((c) => c.value), ["Q12", "Q13"]);
  assert.deepEqual(values(result, "P36"), ["Q13"]);
});

test("a country with several capitals keeps them all and is flagged", () => {
  const bundle = capitalsBundle(
    mapOf(item("Q258", "South Africa", { P297: now("ZA"), P36: now("Q3926", "Q5465") })),
    mapOf(item("Q3926", "Pretoria", { P625: now("Point(28.2 -25.7)") }), item("Q5465", "Cape Town")),
  );
  assert.deepEqual(bundle.entities.map((e) => [e.name, e.countries]), [["Pretoria", ["ZA"]], ["Cape Town", ["ZA"]]]);
  assert.equal(bundle.review.length, 1);
});

test("closed parks and parks without a current country are left out and listed for review", () => {
  const bundle = nationalParksBundle(
    mapOf(
      item("Q1", "Open Park", { P17: now("Q55"), P625: now("Point(5 52)"), P757: now("314rev-002") }),
      item("Q2", "Closed Park", { P17: now("Q55"), P576: now("1990-01-01") }),
      item("Q3", "Lost Park", { P17: now("Q999") }),
    ),
    new Map([["Q55", "NL"]]),
  );
  assert.deepEqual(bundle.entities.map((e) => e.name), ["Open Park"]);
  assert.deepEqual(bundle.entities[0].attributes, { whs_refs: ["314-002"] });
  assert.equal(bundle.review.length, 3);
});

test("a shared ground appears once, and clubs that left the league do not count", () => {
  const ground = { P115: now("Q80"), P118: now("Q70") };
  const bundle = stadiumsBundle(
    { Q70: "Netherlands" },
    mapOf(
      item("Q1", "Home FC", ground),
      item("Q2", "Tenant FC", ground),
      item("Q3", "Relegated FC", { P115: now("Q81"), P118: now("Q71") }),
    ),
    mapOf(item("Q80", "Big Ground", { P17: now("Q55") }), item("Q81", "Small Ground", { P17: now("Q55") })),
    new Map([["Q55", "NL"]]),
  );
  assert.deepEqual(bundle.entities.map((e) => e.name), ["Big Ground"]);
  assert.deepEqual(bundle.entities[0].attributes.clubs, ["Home FC", "Tenant FC"]);
});

test("a club with an outdated ground on Wikidata gets the corrected one", () => {
  const venue = { P17: now("Q145") };
  const bundle = stadiumsBundle(
    { Q9448: "England" },
    mapOf(item("Q19571", "Brentford F.C.", { P115: now("Q1546623"), P118: now("Q9448") })),
    mapOf(item("Q1546623", "Griffin Park", venue), item("Q4961609", "Brentford Community Stadium", venue)),
    new Map([["Q145", "GB"]]),
  );
  assert.deepEqual(bundle.entities.map((e) => e.name), ["Brentford Community Stadium"]);
});

test("a park still in use stays, whatever Wikidata's end date says", () => {
  const park = item("Q491005", "Virgin Islands National Park", { P17: now("Q30"), P576: now("2017-06-01") });
  const bundle = nationalParksBundle(new Map([[park.id, park]]), new Map([["Q30", "US"]]));
  assert.deepEqual(bundle.entities.map((e) => e.qid), ["Q491005"]);
});

test("every hand-picked list builds without problems", async () => {
  for (const [name, build] of Object.entries(CURATED_BUILDERS)) {
    assert.deepEqual(validateBundle(await build()), [], name);
  }
});

test("a restaurant on 50 Best and Michelin is described the same on both, plus its stars", async () => {
  const fiftyBest = await CURATED_BUILDERS.restaurants();
  const michelin = await CURATED_BUILDERS["michelin-three-star"]();
  const find = (name: string, list: typeof michelin) => list.entities.find((e) => e.name === name);
  const known = find("Kadeau", fiftyBest)!;
  const shared = find("Kadeau", michelin)!;
  assert.deepEqual({ ...shared, aliases: [], attributes: {} }, { ...known, rank: undefined, attributes: {} });
  assert.deepEqual(shared.aliases, ["Kadeau Copenhagen"]);
  const keys = new Set(fiftyBest.entities.map((e) => e.importKey ?? e.qid));
  assert.equal(michelin.entities.filter((e) => keys.has(e.importKey ?? e.qid ?? "")).length, 19);
});

test("every endurance race has its track, every musical its theatres, every journey its end", async () => {
  const races = await CURATED_BUILDERS["endurance-races"]();
  assert.deepEqual(races.entities.filter((e) => !e.trackQid), []);
  const { entities: musicals } = await CURATED_BUILDERS.musicals();
  assert.deepEqual(musicals.filter((e) => (e.attributes.venues as unknown[]).length === 0), []);
  const { entities: journeys } = await CURATED_BUILDERS["rail-journeys"]();
  assert.deepEqual(journeys.find((e) => e.name === "Bernina Express")?.countries, ["CH", "IT"]);
  assert.deepEqual(journeys.find((e) => e.name === "Belgrade–Bar railway")?.countries, ["RS", "ME"]);
  assert.deepEqual(journeys[0].attributes.end, { lat: 46.49797, lng: 9.84639 });
});

test("a book that won two prizes is the same entity on both lists", async () => {
  const find = async (list: string) =>
    (await CURATED_BUILDERS[list]()).entities.find((e) => e.importKey === "book/demon-copperhead-kingsolver");
  const book = await find("womens-prize-fiction");
  assert.deepEqual(await find("pulitzer-fiction"), book);
  assert.deepEqual(book?.attributes.awards, [
    { name: "Women's Prize for Fiction", year: 2023 },
    { name: "Pulitzer Prize for Fiction", year: 2023 },
  ]);
  assert.equal(await find("booker-prize"), undefined);
});

test("a climb on a nearby mountain's Wikidata id does not claim to be that mountain", async () => {
  const { entities } = await CURATED_BUILDERS.climbs();
  const alpe = entities.find((e) => e.importKey === "climb/alpe-dhuez");
  assert.equal(alpe?.qid, null);
  assert.equal(alpe?.attributes.nearby_wikidata, "Q214364");
});

const circuit = (id: string, countryId: string) => ({
  id, fullName: id, name: id, previousNames: "", type: "STREET", placeName: "", countryId, latitude: "1", longitude: "2", length: "3",
});
const race = (year: string, circuitId: string) => ({ id: `${year}-${circuitId}`, year, circuitId });
const formula1: F1Data = {
  countries: [{ id: "netherlands", alpha2Code: "NL" }, { id: "austria", alpha2Code: "AT" }],
  circuits: [circuit("zandvoort", "netherlands"), circuit("zeltweg", "austria"), circuit("never-raced", "austria")],
  races: [race("1985", "zandvoort"), race("2021", "zandvoort"), race("1964", "zeltweg")],
};

test("circuits without a Formula 1 race are left out, and the others know their first and last year", () => {
  const { entities } = f1CircuitsBundle(formula1);
  assert.deepEqual(entities.map((e) => [e.qid, e.importKey]), [["Q173083", undefined], [null, "circuit/zeltweg"]]);
  assert.deepEqual([entities[0].attributes.f1_first_year, entities[0].attributes.f1_last_year], [1985, 2021]);
});

test("all race tracks include the Formula 1 circuits once, unchanged but for extra aliases", () => {
  const f1 = f1CircuitsBundle(formula1);
  const bundle = raceTracksBundle(
    f1,
    mapOf(
      item("Q173083", "Circuit Zandvoort", { P17: now("Q55") }),
      item("Q172864", "Zeltweg Air Base", { P17: now("Q40") }),
      item("Q1", "TT Circuit Assen", { P17: now("Q55"), P625: now("Point(6.5 52.9)") }),
      item("Q2", "Nowhere Speedway"),
    ),
    new Map([["Q55", "NL"], ["Q40", "AT"]]),
  );
  assert.deepEqual(bundle.entities.map((e) => e.name), ["zandvoort", "zeltweg", "TT Circuit Assen"]);
  assert.deepEqual(bundle.entities[0], { ...f1.entities[0], aliases: ["Circuit Zandvoort"] });
  assert.ok(bundle.review.some((note) => note.startsWith("Nowhere Speedway")));
});

test("generations become choices, and a wrong year order is refused", () => {
  assert.deepEqual(parseGenerations("1974 Mk1; 2018 W463, new body"), [
    { from: 1974, name: "Mk1" },
    { from: 2018, name: "W463, new body" },
  ]);
  assert.equal(parseGenerations(""), undefined);
  assert.throws(() => parseGenerations("1983 Mk2; 1974 Mk1"));
  assert.throws(() => parseGenerations("Mk1"));
});

test("cars and LEGO sets have no country, and only kept sets are built", async () => {
  const cars = await CURATED_BUILDERS.cars();
  const lego = await CURATED_BUILDERS["lego-sets"]();
  for (const bundle of [cars, lego]) {
    assert.deepEqual(validateBundle(bundle), []);
    assert.ok(bundle.entities.every((e) => e.countries.length === 0));
  }
  const cafe = lego.entities.find((e) => e.importKey === "10182-1");
  assert.deepEqual(cafe?.attributes, { set_number: "10182", year: 2007, pieces: 2058, group: "Modular Buildings" });
  assert.equal(lego.source, "rebrickable");
  assert.ok(!lego.entities.some((e) => e.importKey === "10242-2"));
});

const branch = (id: string, extra: Partial<Candidate> = {}): Candidate => ({
  id, confidence: 0.9, brand: null, names: { primary: "McDonald's" }, sources: [{ dataset: "meta" }],
  operating_status: "open", taxonomy: { primary: "fast_food_restaurant" },
  addresses: [{ freeform: "Damrak 8", locality: "AMSTERDAM", country: "NL" }],
  bbox: { xmin: 4.9, xmax: 4.9, ymin: 52.37, ymax: 52.37 }, ...extra,
});

test("McDonald's: keeps restaurants once, drops cafés, closed ones and other places", () => {
  const elsewhere = { xmin: 5.1, xmax: 5.1, ymin: 52.1, ymax: 52.1 };
  const kept = cleanBranches([
    branch("a"),
    branch("same-place", { confidence: 0.6 }),
    branch("cafe", { bbox: elsewhere, names: { primary: "McCafé McDonald's" } }),
    branch("closed", { bbox: elsewhere, operating_status: "permanently_closed" }),
    branch("house", { bbox: elsewhere, names: { primary: "Ronald McDonald Huis" } }),
    branch("lawyer", { bbox: elsewhere, names: { primary: "McDonald's Law" }, taxonomy: { primary: "lawyer" } }),
    branch("russia", { bbox: elsewhere, addresses: [{ freeform: null, locality: "Moscow", country: "RU" }] }),
  ]);
  assert.deepEqual(kept.map((b) => [b.id, b.city, b.street]), [["a", "Amsterdam", "Damrak 8"]]);
});

test("McDonald's: a house number goes after the street where that is the custom", () => {
  const addresses = [{ freeform: "45-47 Kalverstraat", locality: "Amsterdam", country: "NL" }];
  assert.equal(cleanBranches([branch("a", { addresses })])[0].street, "Kalverstraat 45-47");
});

test("McDonald's: two well-supported branches in one city centre both stay", () => {
  const nextStreet = { xmin: 4.9, xmax: 4.9, ymin: 52.3725, ymax: 52.3725 };
  const kept = cleanBranches([
    branch("a"),
    branch("b", { bbox: nextStreet, addresses: [{ freeform: "Nieuwendijk 200", locality: null, country: "NL" }] }),
  ]);
  assert.deepEqual(kept.map((b) => [b.id, b.city]), [["a", "Amsterdam"], ["b", "Amsterdam"]]);
});

test("McDonald's: a sure branch from one source outlives the chain's own count, a weak one does not", () => {
  const only = (id: string, i: number, confidence: number, dataset: string) => branch(id, {
    confidence, operating_status: null, sources: [{ dataset }], bbox: { xmin: -56 + i / 10, xmax: -56 + i / 10, ymin: 5, ymax: 5 },
    addresses: [{ freeform: `Straat ${i}`, locality: "Paramaribo", country: "SR" }],
  });
  // The chain counts two in Suriname. An open McCafé at the door says that the restaurant is open too.
  const cafe = { ...only("cafe", 4, 0.9, "Uberall"), names: { primary: "McCafé" }, operating_status: "open" };
  const kept = cleanBranches([
    only("sure", 1, 0.99, "Microsoft"), only("weak", 2, 0.85, "Microsoft"), only("old", 3, 0.77, "Foursquare"), only("beside-cafe", 4, 0.77, "Foursquare"), cafe,
  ]);
  assert.deepEqual(kept.map((b) => b.id), ["beside-cafe", "sure"]);
});

test("McDonald's: a sure branch 300 metres on at another address is not a double", () => {
  const near = { xmin: 4.9, xmax: 4.9, ymin: 52.3727, ymax: 52.3727 };
  const other = (confidence: number, freeform: string) =>
    cleanBranches([branch("a"), branch("b", { bbox: near, confidence, operating_status: null, addresses: [{ freeform, locality: "Amsterdam", country: "NL" }] })]).length;
  assert.equal(other(0.99, "Nieuwendijk 212"), 2);
  assert.equal(other(0.8, "Nieuwendijk 212"), 1);
  assert.equal(other(0.99, "Nieuwendijk"), 1);
});

test("closed dates in words become the form the app reads", () => {
  const given = ["Year 2018", "October 2024", "19 March 2027", "2027-03-19", "Date unknown", ""];
  assert.deepEqual(given.map(closedDate), ["2018", "2024-10", "2027-03-19", "2027-03-19", "yes", undefined]);
  assert.throws(() => closedDate("sometime"), /Not a date/);
});

test("a thing on a museum list and an attraction list is one thing, with its own place on each", async () => {
  const [museums, sights] = [await CURATED_BUILDERS["museums-amsterdam"](), await CURATED_BUILDERS["attractions-amsterdam"]()];
  const find = (b: typeof museums, key: string) => b.entities.find((e) => (e.importKey ?? e.qid) === key);
  const nemo = "museum/amsterdam/nemo-science-museum";
  assert.deepEqual({ ...find(sights, nemo), rank: 0 }, { ...find(museums, nemo), rank: 0 });
  assert.equal(find(sights, nemo)?.rank, 23);
  assert.equal(find(sights, "whs 1349")?.whsRef, "1349");
  assert.ok(find(sights, "Q207109")?.attributes.clubs);
  assert.equal(find(museums, "museum/amsterdam/museum-of-bags-and-purses")?.attributes.closed, "2020-03");
});
