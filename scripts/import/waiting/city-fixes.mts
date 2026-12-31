import { writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

// Things we already had in the nine cities of cities.mts, put right by hand (31 Dec 2026): names that people use, and what is closed.
// Dates come from the places themselves or the tourist office of the city.
const NAMES: Record<string, [id: string, name: string][]> = {
  cathedrals: [["Q48435", "Sagrada Família"], ["Q17155", "Barcelona Cathedral"], ["Q84090", "St John Lateran"]],
  museums: [
    ["Q1895953", "Centre Pompidou"], ["Q537515", "Cité de l'Architecture"], ["Q656296", "Jeu de Paume"], ["Q1284688", "Fondation Cartier"], ["Q642825", "Musée de la Préfecture de Police"],
    ["Q233098", "Museum für Naturkunde"],
    ["Q1067140", "MACBA"], ["Q2945260", "CCCB"], ["Q15807030", "Archaeology Museum of Catalonia"],
    ["Q1492387", "Galleria Nazionale d'Arte Moderna"], ["Q2669644", "MACRO"], ["Q3867996", "Ara Pacis Museum"], ["Q2729588", "Museo Barracco"],
    ["Q460889", "Museo Reina Sofía"], ["Q948580", "Lope de Vega House"],
    ["Q947082", "Museo della Scienza e della Tecnologia"], ["Q1533416", "Milan Natural History Museum"],
    ["Q1799158", "La Specola"],
  ],
  "football-venues": [["Q133566", "San Siro"]],
  "castles-and-palaces": [],
};
/** `reopens` "yes": nobody says when. */
const CLOSED: [id: string, name: string, closed: string, reopens: string][] = [
  ["Q1895953", "Centre Pompidou", "2025-09", "2030"],
  ["Q1954498", "Musée Nissim de Camondo", "2024-08", "2030"],
  ["Q1457391", "Galerie de Paléontologie et d'Anatomie comparée", "2026-01-19", "2027"],
  ["Q157298", "Pergamon Museum", "2023-10", "2027-06-04"],
  ["Q641630", "Berggruen Museum", "2022-09-05", "yes"],
  ["Q170152", "Neue Pinakothek", "2019", "2029"],
  ["Q452685", "Munich City Museum", "2024-01-08", "2031"],
  ["Q3005742", "Crypta Balbi", "2023-01", "yes"],
];
/** Missing because Wikidata calls it only an Olympic stadium. */
const OLYMPIASTADION: WaitingThing = {
  source: "wikidata", key: "Q151374", qid: "Q151374", name: "Olympiastadion", place: "Berlin, Germany", lat: 52.514722, lng: 13.239444, countries: ["DE"], city: "Q64",
  aliases: ["Olympiastadion Berlin", "Berlin Olympic Stadium"], attributes: { wikidata: "Q151374", city: "Berlin", clubs: ["Hertha BSC"], capacity: 74475 }, score: 72,
};

const fix = (id: string, name: string, attributes = {}): WaitingThing =>
  ({ source: "wikidata", key: id, qid: id, name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes, score: 0 });
for (const [list, name, category] of [["museums", "Museums", "museum"], ["cathedrals", "Cathedrals", "cathedral"], ["football-venues", "Football venues", "stadium"], ["castles-and-palaces", "Castles and palaces", "castle"]]) {
  const things = new Map(NAMES[list].map(([id, called]) => [id, fix(id, called)]));
  if (list === "museums") for (const [id, called, closed, reopens] of CLOSED) things.set(id, fix(id, things.get(id)?.name ?? called, { closed, reopens }));
  // A museum in a palace: on that list only.
  if (list === "castles-and-palaces") things.set("Q820872", fix("Q820872", "Ca' d'Oro", { closed: "2026-02-02", reopens: "2028" }));
  if (list === "football-venues") things.set(OLYMPIASTADION.key, OLYMPIASTADION);
  const file: WaitingFile = {
    key: `${list}_city_fixes`, list, name, fixes: true, source: "Pinpoint, for the new city lists", builtAt: "2026-12-31",
    credit: WIKIDATA_CREDIT,
    category: { key: category }, questions: [], groups: [], cities: [], things: [...things.values()],
  };
  await writeFile(path.join(import.meta.dirname, `fixes-${list}.json`), JSON.stringify(file));
  console.log(`${name}: ${things.size}`);
}
