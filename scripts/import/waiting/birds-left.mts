import { writeFile } from "node:fs/promises";
import path from "node:path";
import { sparql } from "../wikidata.mts";

/**
 * Every living bird species with an English name, for who misses one on our list Birds (Alex, 30 Dec 2026: "add a new one
 * without map"). Only names, in a file the app searches; one becomes a thing when somebody adds it. Species that eBird knows,
 * from Wikidata (CC0), best known first.
 *   node scripts/import/waiting/birds-left.mts
 */
const BIRD = "?i wdt:P3444 ?e ; wdt:P105 wd:Q7432 .";
const [all, titles, dutch, gone] = await Promise.all([
  sparql(`SELECT DISTINCT ?i ?l ?t ?n WHERE { ${BIRD} ?i wdt:P225 ?t ; wikibase:sitelinks ?n . OPTIONAL { ?i rdfs:label ?l FILTER(LANG(?l) = "en") } }`),
  sparql(`SELECT ?i ?t WHERE { ${BIRD} ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?t }`),
  sparql(`SELECT ?i ?l WHERE { ${BIRD} ?i rdfs:label ?l FILTER(LANG(?l) = "nl") }`),
  sparql(`SELECT DISTINCT ?i WHERE { ${BIRD} { ?i wdt:P141 wd:Q237350 } UNION { ?i wdt:P31 wd:Q23038290 } }`),
]);
const title = new Map(titles.map((r) => [r.i, r.t.replace(/ \([^)]+\)$/, "")])), nl = new Map(dutch.map((r) => [r.i, r.l])), extinct = new Set(gone.map((r) => r.i));
const rows = new Map<string, { row: [string, string, string, string]; n: number }>();
for (const r of all) {
  if (extinct.has(r.i) || rows.has(r.i)) continue;
  const isName = (s?: string): s is string => !!s && s.toLowerCase() !== r.t.toLowerCase();
  // Wikipedia writes a name as we do: "Blue rock thrush".
  const name = [title.get(r.i), r.l].find(isName), other = nl.get(r.i);
  if (name) rows.set(r.i, { row: [r.i, name.charAt(0).toUpperCase() + name.slice(1), r.t, isName(other) && other.toLowerCase() !== name.toLowerCase() ? other : ""], n: Number(r.n) });
}
const sorted = [...rows.values()].sort((a, b) => b.n - a.n || a.row[0].localeCompare(b.row[0]));
await writeFile(path.join(import.meta.dirname, "../../../src/lib/left-out/birds.json"), `[\n${sorted.map((x) => JSON.stringify(x.row)).join(",\n")}\n]\n`);
console.log(`${sorted.length} birds, ${extinct.size} extinct and ${all.length - sorted.length - extinct.size} double or without an English name left out`);
