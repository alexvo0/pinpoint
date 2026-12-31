import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogue Wineries (Alex, 31 Dec 2026: "Wine farms / wineries could be a nice one for content"), and the list
 * "World's 50 Best Vineyards", a part of it. From wineries.tsv, a first set of about 2,500: South Africa, the UK, the
 * Netherlands and Belgium from Overture Maps with shops and merchants taken out, France, Italy, Spain, Germany and the
 * rest of the world the known ones (named by hand or with a Wikipedia article). The long tail can follow in files.
 *   node scripts/import/waiting/wineries.mts
 * Each November: the new 50 Best, in the column of that name.
 */
const here = import.meta.dirname;
const countryName = new Intl.DisplayNames("en", { type: "region" });

const rows = (await readFile(path.join(here, "wineries.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const things = rows.map(([ref, qid, name, town, country, lat, lng, about, best, from, website, pages]) => {
  const [source, key] = [ref.slice(0, ref.indexOf(" ")), ref.slice(ref.indexOf(" ") + 1)];
  if (source !== CURATED && source !== WIKIDATA) throw new Error(`${name}: unknown source ${source}`);
  const thing: WaitingThing = {
    source, key, qid: qid || null, name, place: [town, countryName.of(country)].filter(Boolean).join(", "), lat: Number(lat), lng: Number(lng), countries: [country], city: null, aliases: [],
    attributes: { ...(town && { city: town }), ...(website && { website }), ...(qid && { wikidata: qid }), ...(about && { approximate_position: true }) },
    score: best ? 200 : from === "hand" ? Math.max(20, Number(pages)) : Number(pages),
    ...(from === "map" && { group: "map" }),
  };
  return { thing, best: Number(best) };
});

const DATE = { key: "date", place: "first" as const };
const MORE = ["rating", "photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }));
const winery: WaitingFile["category"] = {
  key: "winery", primitive: "place", name: "Winery", plural: "wineries", heading: "Wine", icon: "Wine", hue: "food", logged: "Been here", wishlisted: "Want to go",
  counted: "visited", repeatable: true, themes: ["food"], details: [DATE, ...MORE], words: "wine, winery, wineries, wine farm, wine estate, vineyard, wijnboerderij, wijngaard, domaine, chateau, bodega, weingut, tasting",
};
const credit = { attribution: "Overture Maps Foundation and Wikidata", licence: null, sourceUrl: "https://docs.overturemaps.org/attribution/" };
const base = { credit, builtAt: new Date().toISOString(), questions: [], cities: [] };
const catalogue: WaitingFile = {
  ...base, key: "wineries", name: "Wineries", description: "Wineries, wine farms and estates all over the world.", source: "Overture Maps, Wikidata and our own picks",
  order: "near", yoursFirst: true, takesMissing: true, score: "Wikipedia pages", category: winery, under: "winery", words: winery.words,
  groups: [{ key: "map", label: "Only known from open map data, not checked one by one", on: "Keep all", start: "on" }], things: things.map((t) => t.thing),
};
const best: WaitingFile = {
  ...base, key: "best_vineyards", name: "World's 50 Best Vineyards", description: "The 2026 list of wine estates to visit.",
  source: "The World's 50 Best Vineyards 2026", credit: { attribution: "The World's 50 Best Vineyards. Places from Overture Maps and OpenStreetMap", licence: null, sourceUrl: "https://www.the50.com/" },
  order: "rank", category: { key: "winery" }, under: "winery", partOf: "wineries", famous: true, words: "best vineyards, wine", groups: [],
  check: { part_of: "wineries", bigger: null, famous: true, picked_by: "The World's 50 Best", picked_url: "https://www.the50.com/stories/News/the-50-best-vineyards-2026-the-1-50-list.html", changes: "Every November", missing: false },
  things: things.filter((t) => t.best).sort((a, b) => a.best - b.best).map((t) => ({ ...t.thing, rank: t.best, score: 51 - t.best, group: undefined })),
};
if (best.things.length !== 50) throw new Error(`${best.name}: ${best.things.length} instead of 50`);
for (const [file, to] of [[catalogue, "wineries"], [best, "best-vineyards"]] as const) {
  await writeFile(path.join(here, `${to}.json`), JSON.stringify(file));
  console.log(`${file.name}: ${file.things.length}, ${file.things.filter((t) => t.group).length} only from the map`);
}
