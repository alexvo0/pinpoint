import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA_CREDIT, type Bundle } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Films, books, series and video games: a catalogue of each (Alex, 27 Dec 2026), to look at in the back-end. It starts
 * with what we have, the best known hundred and the winners of prizes; the hundreds of thousands of others are names in
 * the files of names (scripts/names) and come on it one by one, when somebody picks them. Writes a file per catalogue for hand-in.mts.
 *   node scripts/import/waiting/title-catalogues.mts <folder with top-films.json, top-books.json, top-series.json, top-video-games.json>
 */
const here = import.meta.dirname, from = process.argv[2];
const FILES: { file: string; top: string; name: string; description: string; prizes: string[] }[] = [
  { file: "films", top: "top-films", name: "Films", description: "Every film you saw.", prizes: ["best-picture"] },
  { file: "books", top: "top-books", name: "Books", description: "Every book you read.", prizes: ["booker-prize", "international-booker", "pulitzer-fiction", "womens-prize-fiction"] },
  { file: "series", top: "top-series", name: "Series", description: "Every series you saw.", prizes: [] },
  { file: "video-games", top: "top-video-games", name: "Video games", description: "Every video game you played.", prizes: [] },
];
for (const f of FILES) {
  const top = JSON.parse(await readFile(path.join(from, `${f.top}.json`), "utf8")) as WaitingFile;
  const things = new Map<string, WaitingThing>(top.things.map((t) => [`${t.source} ${t.key}`, t]));
  for (const prize of f.prizes) {
    const bundle = JSON.parse(await readFile(path.join(here, "../built", `${prize}.json`), "utf8")) as Bundle;
    for (const e of bundle.entities) {
      const source = bundle.source ?? CURATED, id = `${source} ${e.importKey}`;
      if (!e.importKey || things.has(id)) continue;
      // Known, but not by how many pages: after the hundred.
      things.set(id, { source, key: e.importKey, qid: e.qid ?? null, name: e.name, place: [e.attributes.author, e.attributes.released ?? e.attributes.year].filter(Boolean).join(", "), lat: null, lng: null, countries: [], city: null,
        aliases: e.aliases, attributes: { ...(e.qid && { wikidata: e.qid }), ...e.attributes }, score: 0 });
    }
  }
  const twice = [...things.values()].filter((t, i, all) => t.qid && all.findIndex((x) => x.qid === t.qid) !== i);
  if (twice.length) throw new Error(`${f.name}: twice under another key: ${twice.map((t) => t.name).join(", ")}`);
  const file: WaitingFile = {
    key: f.file.replace(/-/g, "_"), name: f.name, description: f.description, source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(), score: "Wikipedia pages",
    category: top.category, yoursFirst: true, questions: [], groups: [], cities: [], things: [...things.values()],
  };
  await writeFile(path.join(here, `${f.file}.json`), JSON.stringify(file));
  console.log(`${f.name}: ${things.size}, of which ${top.things.length} well known`);
}
