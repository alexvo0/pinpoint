import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NOT_LINKED } from "../catalogues/museums.mts";
import { WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogues Night clubs, Music festivals, Film festivals and Cultural festivals (Alex, 31 Dec 2026), to look at in the back-end. What is on them was chosen by hand and
 * stands in clubs.tsv and festivals.tsv, with the type of music only where a source says it. Writes a file per list for hand-in.mts.
 *   node scripts/import/waiting/clubs-festivals.mts <file with "Wikidata id|name" of the cities that are live, one a line>
 */
const here = import.meta.dirname, countryName = new Intl.DisplayNames("en", { type: "region" });
const cities = new Map((await readFile(process.argv[2], "utf8")).split("\n").filter(Boolean).map((l) => l.split("|") as [string, string]));
const read = async (name: string) => (await readFile(path.join(here, name), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
/** Fuller there than elsewhere (Alex, 31 Dec 2026). */
const LAUNCH = new Set(["GB", "BE", "ZA", "NL", "FR", "DE", "ES", "IT"]);
const many = (s: string) => s.split(", ").filter(Boolean);
const cityOf = (qid: string) => (cities.has(qid) && !NOT_LINKED.has(qid) ? qid : null);
const place = (city: string | null, town: string, iso: string) => [(city && cities.get(city)) || town.replace(/, [A-Z][\w ]+$/, ""), countryName.of(iso)].filter(Boolean).join(", ");
const closedAsk = (such: string) => ({ key: "closed", kind: "tag" as const, label: "Closed or ended", on: "Keep, marked closed", off: "Leave off", start: "on" as const, things: "ones that are gone", such });

const clubs = (await read("clubs.tsv")).map(([source, key, qid, name, town_id, town, iso, lat, lng, about, closed, music, pages]): WaitingThing => {
  const city = cityOf(town_id);
  return {
    source, key, qid: qid || null, name, place: place(city, town, iso), lat: Number(lat), lng: Number(lng), countries: [iso], city, aliases: [], score: Number(pages),
    attributes: { ...(!city && town && { city: town }), ...(music && { music: many(music) }), ...(about && { approximate_position: "yes" }), ...(closed && { closed }) },
    tags: closed ? ["closed"] : [], ...(!Number(pages) && LAUNCH.has(iso) && { group: "launch" }),
  };
});

/** Every sort but music is a choice of its own: "Film" is on the list or it isn't. */
const SORTS: [sort: string, key: string, such: string][] = [
  ["Film", "film", "the Cannes Film Festival"], ["Carnival", "carnival", "the Carnival of Venice"], ["Food and drink", "food", "Oktoberfest"], ["Arts and theatre", "arts", "the Edinburgh Festival Fringe"],
  ["Light and flower", "lights", "the Fête des Lumières in Lyon"], ["Traditional", "traditional", "San Fermín"], ["Pride", "pride", "Pride Amsterdam"],
];
const festivals = (await read("festivals.tsv")).map(([source, key, name, others, sort, town_id, town, iso, lat, lng, about, closed, music, month, first, pages, local]): WaitingThing => {
  const city = cityOf(town_id), tag = SORTS.find(([s]) => s === sort)?.[1];
  if (!tag && sort !== "Music") throw new Error(`${name}: unknown sort ${sort}`);
  return {
    source, key, qid: source === "wikidata" ? key : null, name, place: place(city, town, iso), what: sort, lat: Number(lat), lng: Number(lng), countries: [iso], city, aliases: others.split("|").filter(Boolean), score: Number(pages),
    attributes: { festival_type: sort, ...(town && { town }), ...(music && { music: many(music) }), ...(month && { usual_month: month }), ...(first && { first_year: Number(first) }), ...(about && { approximate_position: "yes" }), ...(closed && { closed }) },
    tags: [...(tag && sort !== "Film" ? [tag] : []), ...(closed ? ["closed"] : [])], ...(local && { group: "local" }),
  };
});

const builtAt = new Date().toISOString();
const CULTURAL = SORTS.filter(([sort]) => sort !== "Film");
/** The catalogue of one sort of festival, or of several with a question for each. */
function fest(key: string, name: string, description: string, themes: string[], sorts: string[], { such, ...look }: { icon?: string; hue?: string; words: string; /** One that is gone. */ such: string }): WaitingFile {
  return {
    key, name, description, source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt, score: "Wikipedia pages", order: "near", category: { key: "festival" }, themes, ...look, yoursFirst: true, takesMissing: true,
    questions: [...(sorts.length > 1 ? CULTURAL.map(([sort, tag, example]) => ({ key: tag, kind: "tag" as const, label: `${sort} festivals`, on: "Keep", off: "Leave off", start: "on" as const, things: `${sort.toLowerCase()} festivals`, such: example })) : []), closedAsk(such)],
    groups: [{ key: "local", label: "No name in English", on: "Use local name", start: "on" }], cities: [], things: festivals.filter((t) => sorts.includes(t.what ?? "")),
  };
}
const files: WaitingFile[] = [
  {
    key: "night-clubs", name: "Night clubs", description: "Night clubs all over the world, famous ones that closed too.", source: "Wikidata and Overture Maps",
    credit: { attribution: "Wikidata and Overture Maps Foundation", licence: "CC0 and CDLA-Permissive-2.0", sourceUrl: "https://overturemaps.org/" }, builtAt, score: "Wikipedia pages", order: "near",
    category: { key: "stadium" }, newUnder: { name: "Clubbing", theme: "music", icon: "MusicNotes", hue: "music" }, icon: "MusicNotes", hue: "music", words: "night clubs, nightclubs, clubs, clubbing, disco, nightlife, techno, house", yoursFirst: true, takesMissing: true,
    questions: [closedAsk("The Haçienda in Manchester")], groups: [{ key: "launch", label: "Smaller ones in the launch countries", on: "Keep all", start: "on" }], cities: [], things: clubs,
  },
  // Three lists, because nobody follows "festivals" as one thing: who goes to Lowlands isn't ticking off Cannes (Alex, 31 Dec 2026).
  fest("music-festivals", "Music festivals", "Music festivals all over the world, large and small.", ["music"], ["Music"], { words: "festivals, music festivals, pop festivals, dance events, jazz festivals", such: "Bestival" }),
  fest("film-festivals", "Film festivals", "Film festivals all over the world.", ["films"], ["Film"], { icon: "FilmSlate", hue: "film", words: "festivals, film festivals, cinema, movies", such: "the Montreal World Film Festival" }),
  fest("cultural-festivals", "Cultural festivals", "Carnivals, traditions, arts, food, light and Pride all over the world.", ["culture"], CULTURAL.map(([s]) => s), { icon: "MaskHappy", hue: "art", words: "festivals, carnival, pride, fairs, traditions, food festivals, light festivals, fringe, theatre festivals", such: "the Uitmarkt in Amsterdam" }),
];
for (const file of files) {
  await writeFile(path.join(here, `${file.key}.json`), JSON.stringify(file));
  const n = (what: (t: WaitingThing) => unknown) => file.things.filter(what).length;
  console.log(`${file.name}: ${file.things.length}; launch countries ${[...LAUNCH].map((k) => `${k} ${n((t) => t.countries[0] === k)}`).join(", ")}; ${n((t) => t.city)} in a city of ours, ${n((t) => t.attributes.music)} with music, ${n((t) => t.attributes.closed)} closed`);
}
