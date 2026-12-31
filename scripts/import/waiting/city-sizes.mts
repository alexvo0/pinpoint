import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Every "Top attractions" has 25 things and every "Top museums" 20 (Alex, 31 Dec 2026), not counting what is closed: that
 * stands at the bottom and is not in the total. These are the lists that were live already with another number. What goes off is
 * the end of each list; Cape Town had only 15 museums, so it gets five.
 *   node scripts/import/waiting/city-sizes.mts
 */
const here = import.meta.dirname;
/** What the database says is closed, or an update would open it again. */
const CLOSED: Record<string, Record<string, string>> = {
  "museum/london/royal-observatory-greenwich": { closed: "2026-11-02", reopens: "2028" },
  "museum/amsterdam/museum-of-bags-and-purses": { closed: "2020-03" },
  "museum/brussels/museum-of-ixelles": { closed: "2018", reopens: "2027-03-19" },
  "museum/brussels/wiertz-museum": { closed: "2024-10", reopens: "yes" },
  "museum/brussels/jewish-museum-of-belgium": { closed: "yes", reopens: "2028" },
  "museum/brussels/mima": { closed: "2025-01" },
  "museum/cape-town/iziko-koopmans-de-wet-house": { closed: "yes", reopens: "yes" },
  "museum/cape-town/irma-stern-museum": { closed: "2025-10" },
};
const known = (source: string, key: string, name: string, rank: number): WaitingThing =>
  ({ source, key, qid: null, name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes: CLOSED[key] ?? {}, rank, score: 0 });
const fresh = (key: string, name: string, lat: number, lng: number, area: string, rank: number, aliases: string[] = []): WaitingThing =>
  ({ source: "wikidata", key, qid: key, name, place: "Cape Town, South Africa", lat, lng, countries: ["ZA"], city: "Q5465", aliases, attributes: { wikidata: key, area, museum_type: "History" }, rank, score: 0 });

const LISTS: [file: string, name: string, open: number, extra: WaitingThing[]][] = [
  ["attractions-london", "Top attractions in London", 25, []],
  ["museums-london", "Top museums in London", 20, []],
  ["museums-amsterdam", "Top museums in Amsterdam", 20, []],
  ["museums-brussels", "Top museums in Brussels", 20, []],
  ["museums-cape-town", "Top museums in Cape Town", 20, [
    // Three we have as sights, each with a museum in it that guides to the city name.
    known("unesco", "916", "Robben Island", 16), known("curated", "landmark/cape-town/castle-of-good-hope", "Castle of Good Hope", 17), known("curated", "landmark/cape-town/groot-constantia", "Groot Constantia", 18),
    fresh("Q15277835", "Simon's Town Museum", -34.191382, 18.427568, "Simon's Town", 19), fresh("Q114433585", "Cape Town Museum of Childhood", -33.955688, 18.486065, "Rondebosch", 20),
  ]],
];

async function save(file: string, name: string, slug: string, things: WaitingThing[], want: number) {
  const open = things.filter((t) => !t.attributes.closed).length;
  if (open !== want) throw new Error(`${name}: ${open} open, not ${want}`);
  const museum = file.startsWith("museums");
  const out: WaitingFile = {
    key: slug === "top-attractions-in-barcelona" ? "attractions_barcelona" : `${file.replaceAll("-", "_")}_size`, list: slug, name, source: "Pinpoint, the same number for every city", builtAt: "2026-12-31", credit: WIKIDATA_CREDIT,
    category: { key: museum ? "museum" : "wonder" }, order: "rank", questions: [], groups: [], cities: [], things,
  };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(out));
  console.log(`${name}: ${open} open, ${things.length - open} closed`);
}

for (const [file, name, want, extra] of LISTS) {
  let left = want - extra.length;
  const things = (parse(await readFile(path.join(here, `../curated/${file}.csv`), "utf8"), { columns: true, bom: true, skip_empty_lines: true, trim: true }) as Record<string, string>[]).filter((r) => r.Decision === "Keep").flatMap((r) => {
    // The sheet still has the Tower as a museum of ours; here it is the World Heritage Site.
    const whs = r["Import key"].match(/^whs (.+)$/)?.[1] ?? (r["Import key"] === "museum/london/tower-of-london" ? "488" : undefined), key = whs ?? r["Import key"];
    if (!CLOSED[key] && left-- <= 0) return [];
    return [known(whs ? "unesco" : "curated", key, r.Name, Number(r["No."]))];
  });
  await save(file, name, name.toLowerCase().replaceAll(" ", "-"), [...things, ...extra], want);
}

// Names as the source has them: the two that were put right by hand keep ours.
const barcelona = (await readFile(path.join(here, "cities.tsv"), "utf8")).split("\n").map((l) => l.split("\t")).filter((r) => r[0] === "Barcelona" && r[1] === "a");
const SAID: Record<string, string> = { Q48435: "Basilica and Expiatory Church of the Holy Family", Q17155: "Cathedral of the Holy Cross and Saint Eulalia", Q908802: "Basilica of Our Lady of the Sea", Q1519964: "Royal Square" };
await save("attractions-barcelona", "Top attractions in Barcelona", "top-attractions-in-barcelona", barcelona.map((r) => known(r[4], r[5], SAID[r[5]] ?? r[6], Number(r[2]))), 25);
