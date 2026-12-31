import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { perItem } from "../catalogues/museums.mts";
import { sparql } from "../wikidata.mts";

/**
 * Every living animal with an English name that somebody may miss on our list Animals (Alex, 30 Dec 2026: "add a new one
 * without map"). Only names, in a file the app searches; one becomes a thing when somebody adds it. From Wikidata (CC0): all
 * birds that eBird knows, and of the other classes what enough Wikipedias write about. Best known first, the birds in front.
 *   node scripts/import/waiting/animals-left.mts
 * It asks for a few minutes per class. A name in animals-candidates.tsv goes before the one of Wikidata.
 */
const GROUPS = ["Birds", "Mammals", "Reptiles", "Amphibians", "Fish", "Insects", "Butterflies", "Dragonflies", "Whales and dolphins", "Sharks and rays", "Spiders and scorpions", "Sea creatures"];
/** Class, from how many Wikipedias, its groups. The first one that fits counts. */
const CLASSES: [latin: string, least: number, groups: string[]][] = [
  ["Cetacea", 8, ["Mammals", "Whales and dolphins"]], ["Mammalia", 8, ["Mammals"]], ["Squamata", 10, ["Reptiles"]], ["Testudines", 10, ["Reptiles"]], ["Crocodilia", 10, ["Reptiles"]], ["Amphibia", 8, ["Amphibians"]],
  ["Chondrichthyes", 10, ["Fish", "Sharks and rays"]], ["Actinopterygii", 20, ["Fish"]], ["Dipnoi", 10, ["Fish"]], ["Coelacanthiformes", 8, ["Fish"]],
  ["Papilionoidea", 15, ["Insects", "Butterflies"]], ["Odonata", 8, ["Insects", "Dragonflies"]], ["Lepidoptera", 25, ["Insects"]], ["Hymenoptera", 20, ["Insects"]], ["Orthoptera", 15, ["Insects"]], ["Diptera", 20, ["Insects"]], ["Hemiptera", 20, ["Insects"]],
  ["Coccinellidae", 20, ["Insects"]], ["Scarabaeidae", 20, ["Insects"]], ["Lucanidae", 20, ["Insects"]], ["Cerambycidae", 20, ["Insects"]],
  ["Araneae", 15, ["Spiders and scorpions"]], ["Scorpiones", 10, ["Spiders and scorpions"]], ["Cephalopoda", 10, ["Sea creatures"]], ["Malacostraca", 15, ["Sea creatures"]], ["Cnidaria", 12, ["Sea creatures"]], ["Echinodermata", 12, ["Sea creatures"]], ["Bivalvia", 20, ["Sea creatures"]],
];
const found = new Map<string, { n: number; groups: string[] }>();
for (const r of await sparql("SELECT DISTINCT ?i ?n WHERE { ?i wdt:P3444 ?e ; wdt:P105 wd:Q7432 ; wikibase:sitelinks ?n }")) found.set(r.i, { n: Number(r.n), groups: ["Birds"] });
const classes = new Map((await sparql(`SELECT ?i ?t WHERE { VALUES ?t { ${CLASSES.map(([t]) => `"${t}"`).join(" ")} } ?i wdt:P225 ?t }`)).map((r) => [r.t, r.i]));
for (const [latin, least, groups] of CLASSES) {
  const rows = await sparql(`SELECT DISTINCT ?i ?n WHERE { hint:Query hint:optimizer "None" . ?i wdt:P171* wd:${classes.get(latin)} . ?i wikibase:sitelinks ?n . FILTER(?n >= ${least}) ?i wdt:P105 wd:Q7432 . }`);
  for (const r of rows) if (!found.has(r.i)) found.set(r.i, { n: Number(r.n), groups });
  console.log(`${latin}: ${rows.length}`);
}
const ids = [...found.keys()], one = async (where: string) => new Map((await perItem(ids, where)).map((r) => [r.i, r.v]));
const latin = await one("?i wdt:P225 ?v"), title = await one("?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?v"), english = await one('?i rdfs:label ?v FILTER(LANG(?v) = "en")'), dutch = await one('?i rdfs:label ?v FILTER(LANG(?v) = "nl")');
// Nobody sees a dodo or a mammoth.
const gone = new Set([...(await sparql("SELECT ?i WHERE { ?i wdt:P141 wd:Q237350 }")), ...(await perItem(ids, "?i wdt:P31 wd:Q23038290"))].map((r) => r.i));
const ours = new Map((await readFile(path.join(import.meta.dirname, "animals-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")).map(([qid, name]) => [qid, name]));
const animals = ids.flatMap((i) => {
  const science = latin.get(i), at = found.get(i)!, isName = (s?: string): s is string => !!s && s.toLowerCase() !== science?.toLowerCase();
  const name = [ours.get(i), title.get(i)?.replace(/ \([^)]+\)$/, ""), english.get(i)].find(isName), other = dutch.get(i);
  if (gone.has(i) || !science || !name || /^(Homo|Australopithecus) /.test(science)) return [];
  return [{ n: at.n, row: [i, name.charAt(0).toUpperCase() + name.slice(1), science, isName(other) && other.toLowerCase() !== name.toLowerCase() ? other : "", at.groups.map((g) => GROUPS.indexOf(g))] as const }];
}).sort((a, b) => Math.min(...a.row[4], 1) - Math.min(...b.row[4], 1) || b.n - a.n || a.row[0].localeCompare(b.row[0]));
await writeFile(path.join(import.meta.dirname, "../../../src/lib/left-out/animals.json"), `{"groups":${JSON.stringify(GROUPS)},\n"animals":[\n${animals.map((a) => JSON.stringify(a.row)).join(",\n")}\n]}\n`);
console.log(`${animals.length} animals`);
