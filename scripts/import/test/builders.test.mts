import assert from "node:assert/strict";
import { test } from "node:test";
import { capitalsBundle } from "../catalogues/capitals.mts";
import { CURATED_BUILDERS } from "../catalogues/curated.mts";
import { circuitsBundle, grandsPrixBundle } from "../catalogues/formula-1.mts";
import { nationalParksBundle } from "../catalogues/national-parks.mts";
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

test("every hand-picked list builds without problems", async () => {
  for (const [name, build] of Object.entries(CURATED_BUILDERS)) {
    assert.deepEqual(validateBundle(await build()), [], name);
  }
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
const race = (year: string, grandPrixId: string, date: string, circuitId: string) => ({
  id: `${year}-${grandPrixId}`, year, round: "1", date, grandPrixId, circuitId, officialName: "",
});
const formula1: F1Data = {
  countries: [{ id: "netherlands", alpha2Code: "NL" }, { id: "mexico", alpha2Code: "MX" }],
  circuits: [circuit("zandvoort", "netherlands"), circuit("mexico-city", "mexico"), circuit("never-raced", "mexico")],
  grandsPrix: [
    { id: "netherlands", fullName: "Dutch Grand Prix" },
    { id: "mexico", fullName: "Mexican Grand Prix" },
  ],
  races: [
    race("1985", "netherlands", "1985-08-25", "zandvoort"),
    race("2021", "netherlands", "2021-09-05", "zandvoort"),
    race("2021", "mexico", "2021-11-07", "mexico-city"),
  ],
};

test("circuits without a race are left out, and the others know their first and last year", () => {
  const { entities } = circuitsBundle(formula1);
  assert.deepEqual(entities.map((e) => e.importKey), ["circuit/zandvoort", "circuit/mexico-city"]);
  assert.deepEqual([entities[0].attributes.first_year, entities[0].attributes.last_year], [1985, 2021]);
});

test("a race sits under its circuit and season, and finds its Wikidata id by date or else by name", () => {
  const bundle = grandsPrixBundle(formula1, [
    { race: "Q1", season: "Q10", name: "1985 Dutch Grand Prix", date: "1985-01-01T00:00:00Z" },
    { race: "Q2", season: "Q11", name: "Something else", date: "2021-09-05T00:00:00Z" },
  ]);
  assert.deepEqual(bundle.entities.map((e) => [e.name, e.qid]), [
    ["1985 Dutch Grand Prix", "Q1"],
    ["2021 Dutch Grand Prix", "Q2"],
    ["2021 Mexico City Grand Prix", null],
  ]);
  assert.deepEqual(bundle.entities[2].aliases, ["2021 Mexican Grand Prix"]);
  assert.deepEqual(bundle.entities[0].parents, [
    { key: "circuit/zandvoort", kind: "geographic" },
    { key: "season/1985", kind: "temporal" },
  ]);
  assert.deepEqual(bundle.containers?.items.map((s) => [s.key, s.qid]), [["season/1985", "Q10"], ["season/2021", "Q11"]]);
  assert.equal(bundle.review.length, 1);
});
