import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The winners of the Grammy for Album of the Year and of the Mercury Prize (Alex, 30 Dec 2026), from
 * albums-candidates.tsv. They stand by themselves until there is a catalogue of albums.
 *   node scripts/import/waiting/albums.mts
 * New rows each year: the Grammy in February, the Mercury in September.
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "albums-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));

const details: NonNullable<WaitingFile["category"]["details"]> = [{ key: "rating", place: "first" }, { key: "date", place: "first" }, ...["photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }))];
const ALBUM: WaitingFile["category"] = {
  key: "album", primitive: "work", name: "Album", plural: "albums", heading: "Albums", icon: "MusicNotes", hue: "music", logged: "Listened", wishlisted: "Want to hear",
  counted: "heard", repeatable: true, themes: ["music"], details, words: "albums, records, vinyl, lp",
};

const LISTS = [
  { list: "grammy", file: "grammy-albums", key: "grammy_album_of_the_year", name: "Grammy Album of the Year", size: 68, award: "Grammy Album of the Year", by: "Recording Academy", url: "https://www.grammy.com/", changes: "Every February", description: "Every winner since 1959." },
  { list: "mercury", file: "mercury-prize", key: "mercury_prize", name: "Mercury Prize winners", size: 35, award: "Mercury Prize", by: "Mercury Prize", url: "https://www.mercuryprize.com/", changes: "Every September", description: "The best album from the UK and Ireland, since 1992." },
];

const builtAt = new Date().toISOString();
for (const l of LISTS) {
  const things: WaitingThing[] = rows.filter((r) => r[0] === l.list).map(([, ref, name, qid, year, artist, released]) => {
    const [source, key] = ref.split(" ");
    return {
      source: source === "wikidata" ? WIKIDATA : CURATED, key, qid: qid || null, name, place: artist, lat: null, lng: null, countries: [], city: null, aliases: [],
      attributes: { ...(qid && { wikidata: qid }), artist, ...(released && { year: Number(released) }), awards: [{ name: l.award, year: Number(year) }] }, score: Number(year),
    };
  });
  if (things.length !== l.size) throw new Error(`${l.name}: ${things.length} instead of ${l.size}`);
  const file: WaitingFile = {
    key: l.key, name: l.name, description: l.description, source: "Wikipedia's table of winners, with Wikidata", credit: WIKIDATA_CREDIT, builtAt, order: "newest", category: ALBUM, under: "album",
    check: { part_of: null, bigger: "Albums", famous: true, picked_by: l.by, picked_url: l.url, changes: l.changes, missing: false }, questions: [], groups: [], cities: [], things,
  };
  await writeFile(path.join(here, `${l.file}.json`), JSON.stringify(file));
  console.log(`${l.name}: ${things.length}`);
}
