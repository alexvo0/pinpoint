import { writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile } from "./types.mts";

/**
 * The circuits Formula 1 races on now: one lasting list, never one per year (Alex, 30 Dec 2026). Each autumn, when Formula 1
 * has announced the next calendar, change the rows below and hand it in again: the same key makes it an update of the list.
 * All are race tracks we have, by their own key, so one tick counts for F1 circuits and Race tracks too.
 *   node scripts/import/waiting/f1-now.mts
 */
const SEASON = 2027;
/** From formula1.com, in the order of the calendar: the race, our circuit. */
const CIRCUITS: [race: string, qid: string, name: string][] = [
  ["Bahrain", "Q171332", "Bahrain International Circuit"], ["Saudi Arabia", "Q102141307", "Jeddah Corniche Circuit"], ["Australia", "Q171288", "Albert Park Circuit"],
  ["Japan", "Q174170", "Suzuka Circuit"], ["China", "Q171358", "Shanghai International Circuit"], ["Miami", "Q106544792", "Miami International Autodrome"],
  ["Canada", "Q172860", "Circuit Gilles Villeneuve"], ["Monaco", "Q171400", "Circuit de Monaco"], ["Portugal", "Q789427", "Algarve International Circuit"],
  ["Great Britain", "Q171402", "Silverstone Circuit"], ["Austria", "Q171566", "Red Bull Ring"], ["Belgium", "Q172851", "Circuit de Spa-Francorchamps"],
  ["Hungary", "Q171356", "Hungaroring"], ["Italy", "Q171417", "Autodromo Nazionale Monza"], ["Spain", "Q126193406", "Circuito de Madring"],
  ["Azerbaijan", "Q17004958", "Baku City Circuit"], ["Türkiye", "Q172743", "TOSFED İstanbul Park"], ["Singapore", "Q171390", "Marina Bay Street Circuit"],
  ["United States", "Q59626", "Circuit of the Americas"], ["Mexico City", "Q173099", "Autódromo Hermanos Rodríguez"], ["São Paulo", "Q171387", "Autódromo José Carlos Pace"],
  ["Las Vegas", "Q113112116", "Las Vegas Street Circuit"], ["Qatar", "Q547535", "Lusail International Circuit"], ["Abu Dhabi", "Q172869", "Yas Marina Circuit"],
];
if (CIRCUITS.length !== 24 || new Set(CIRCUITS.map((c) => c[1])).size !== 24) throw new Error("Not 24 different circuits");

const file: WaitingFile = {
  key: "current_f1_circuits", name: "Current F1 circuits", description: `The ${CIRCUITS.length} circuits on the Formula 1 calendar of ${SEASON}.`,
  // Part of Race tracks and not of F1 circuits, because parts go one level deep. Nobody picks it: it is the whole calendar.
  check: { part_of: "race-tracks", bigger: null, famous: false, picked_by: null, picked_url: null, changes: "Once a year, when Formula 1 announces the next calendar", missing: false },
  category: { key: "race_track" }, order: "az", source: `Formula 1's calendar of ${SEASON}`, credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(), questions: [], groups: [], cities: [],
  things: CIRCUITS.map(([race, qid, name]) => ({ source: WIKIDATA, key: qid, qid, name, place: race, lat: null, lng: null, countries: [], city: null, aliases: [], attributes: {}, score: 0 })),
};
await writeFile(path.join(import.meta.dirname, "f1-now.json"), JSON.stringify(file));
console.log(`${file.name}: ${file.things.length}`);
