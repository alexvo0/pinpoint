import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The update that makes the catalogue Birds into Animals (Alex renamed it, 30 Dec 2026): the birds it has, now with their sort,
 * the birds of the launch countries that the question about Wikipedia pages kept off, and animals-candidates.tsv. No question
 * and no group: what is in the file belongs on it. What is on the list already gets its sort from a migration (20270127100000_animals.sql),
 * or 2,714 changes would wait that all say "Birds".
 *   node scripts/import/waiting/animals.mts <birds.json, as handed in> <live.tsv: qid and name of what is on the list>
 */
const here = import.meta.dirname, lines = async (file: string) => (await readFile(file, "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const birds = JSON.parse(await readFile(process.argv[2], "utf8")) as WaitingFile, live = new Map((await lines(process.argv[3])).map(([qid, name]) => [qid, name]));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const things = new Map<string, WaitingThing>(birds.things.map((t) => [t.key, { ...t, group: undefined, name: live.get(t.key) ?? t.name, attributes: { ...t.attributes, ...(!live.has(t.key) && { animal_groups: ["Birds"] }) } }]));
for (const [qid, name, latin, dutch, sorts, pages, , other] of await lines(path.join(here, "animals-candidates.tsv"))) {
  const called = live.get(qid) ?? name, aliases = new Map([latin, ...other.split("|"), dutch].filter((s) => s && s.toLowerCase() !== called.toLowerCase()).map((s) => [s.toLowerCase(), capital(s)]));
  things.set(qid, { source: WIKIDATA, key: qid, qid, name: called, place: "", lat: null, lng: null, countries: [], city: null, aliases: [...aliases.values()], score: Number(pages),
    attributes: { wikidata: qid, latin_name: latin, ...(sorts && !live.has(qid) && { animal_groups: sorts.split("|") }) } });
}
const file: WaitingFile = {
  key: "birds", name: "Animals", description: "Animals from all over the world.", source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(),
  category: { key: "animal" }, under: "animal", yoursFirst: true, score: "Wikipedia pages", words: "animals, wildlife, birds, birding, birdwatching, mammals, butterflies, reptiles, fish, insects, dieren, vogels",
  questions: [], groups: [], cities: [], things: [...things.values()].sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)),
};
const missing = [...live.keys()].filter((q) => !things.has(q));
if (missing.length) throw new Error(`On the list and not in the file, so they would go off it: ${missing.join(", ")}`);
await writeFile(path.join(here, "animals.json"), JSON.stringify(file));
console.log(`Animals: ${file.things.length}, ${file.things.filter((t) => live.has(t.key)).length} on the list now`);
