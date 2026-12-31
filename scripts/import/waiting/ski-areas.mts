import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile } from "./types.mts";

/**
 * The update of Ski resorts that says which ski area each one is in (Alex, 31 Dec 2026), from ski-areas.tsv. Everything on the
 * list is in it, because what isn't shows as gone; what stands by itself only says its name, so it doesn't come up. What
 * people call an area besides its name is in the migration 20270201120000_ski_areas.sql: change both together.
 *   node scripts/import/waiting/ski-areas.mts <live.json: source, key, qid, name, closed and reopens of what is on the list>
 */
type Live = { source: string; key: string; qid: string; name: string; closed: string; reopens: string };
const here = import.meta.dirname, live = JSON.parse(await readFile(process.argv[2], "utf8")) as Live[];
const areas = (await readFile(path.join(here, "ski-areas.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")).map(([area, , resorts]) => ({ area, resorts: resorts.split(", ") }));
const unknown = areas.flatMap((a) => a.resorts).filter((r) => live.filter((l) => l.name === r).length !== 1);
if (unknown.length) throw new Error(`Not on the list, or twice: ${unknown.join(", ")}`);
// The smallest area first.
areas.sort((a, b) => a.resorts.length - b.resorts.length || a.area.localeCompare(b.area));
const file: WaitingFile = {
  key: "ski_resorts", name: "Ski resorts", source: "skiresort.com, France.fr and Wikipedia", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(), category: { key: "ski_resort" }, order: "near", takesMissing: true,
  questions: [], groups: [], cities: [],
  things: live.map((t) => {
    const its = areas.filter((a) => a.resorts.includes(t.name)).map((a) => a.area);
    return { source: t.source, key: t.key, qid: t.qid || null, name: t.name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], score: 0,
      attributes: { ...(its.length && { ski_areas: its }), ...(t.closed && { closed: t.closed }), ...(t.reopens && { reopens: t.reopens }) } };
  }),
};
await writeFile(path.join(here, "ski-resorts.json"), JSON.stringify(file));
console.log(`${file.things.length} resorts, ${file.things.filter((t) => t.attributes.ski_areas).length} in ${areas.length} areas`);
