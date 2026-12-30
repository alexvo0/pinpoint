import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogue of whisky distilleries (Alex, 30 Dec 2026), from whisky-candidates.tsv. Deeper in the launch countries.
 *   node scripts/import/waiting/whisky.mts
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "whisky-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const countryName = new Intl.DisplayNames("en", { type: "region" });

const things: WaitingThing[] = rows.map(([ref, name, qid, country, lat, lng, town, approx, state, pages]) => {
  const [source, key] = ref.split(" ");
  const closed = state.startsWith("closed") ? state.slice(7) : null;
  return {
    source: source === "wikidata" ? WIKIDATA : CURATED, key, qid: qid || null, name, place: [town, countryName.of(country)].filter(Boolean).join(", "),
    lat: Number(lat), lng: Number(lng), countries: [country], city: null, aliases: [`${name} distillery`],
    attributes: { ...(qid && { wikidata: qid }), ...(town && { city: town }), ...(approx && { approximate_position: true }), ...(closed && { closed }) },
    score: Number(pages), ...(closed && { tags: ["closed"] }), ...((state === "unsure" || state === "company") && { group: state }),
  };
});

const DATE = { key: "date", place: "first" as const };
const MORE = ["photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }));
const file: WaitingFile = {
  key: "whisky_distilleries", name: "Whisky distilleries", description: "Whisky distilleries all over the world.", source: "Wikidata, Wikipedia and local lists",
  credit: { attribution: "Wikidata and OpenStreetMap", licence: null, sourceUrl: WIKIDATA_CREDIT.sourceUrl }, builtAt: new Date().toISOString(),
  order: "near", yoursFirst: true, takesMissing: true, score: "Wikipedia pages",
  category: { key: "distillery", primitive: "place", name: "Distillery", plural: "distilleries", heading: "Whisky", icon: "Wine", hue: "food", logged: "Been here", wishlisted: "Want to go",
    counted: "visited", repeatable: true, themes: ["food"], details: [DATE, ...MORE], words: "whisky, whiskey, distillery, scotch, single malt, bourbon" },
  under: "distillery",
  questions: [{ key: "closed", kind: "tag", label: "Closed or gone", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed distilleries", such: "Dallas Dhu" }],
  groups: [
    { key: "unsure", label: "Not on a current list, probably closed long ago", start: "off" },
    { key: "company", label: "A company or brand, not a distillery", start: "off" },
  ],
  cities: [], things,
};
await writeFile(path.join(here, "whisky-distilleries.json"), JSON.stringify(file));
console.log(`${file.name}: ${things.length}, ${things.filter((t) => t.tags).length} closed, ${things.filter((t) => t.group).length} to look at`);
