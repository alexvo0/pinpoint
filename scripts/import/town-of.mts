import { perItem } from "./catalogues/museums.mts";
import { sparql } from "./wikidata.mts";

// Which town a building is in, from what Wikidata says it stands in (CC0): the first town, city or village on the way up.
// No town is better than a wrong one: a part of a town, a county or a region is never given as one.

export type Area = { name: string | null; kinds: string[]; up: string[]; ended?: boolean };
export type Kinds = { settlements: Set<string>; municipalities: Set<string>; parts: Set<string> };
const LEVELS = 5;

/** Words that a municipality has and the town that people mean hasn't. */
export const plainTown = (name: string) => name === "Washington, D.C." ? name : name.replace(/,.*$/, "").replace(/\s*\(.*\)$/, "")
  .replace(/^(?:City|Town|Municipality|Comune|Commune|Borough|Metropolitan City) of (?:the )?/i, "").replace(/^Greater London$/, "London")
  .replace(/\s+(?:(?:urban|rural|city|district|local|metropolitan|special|territorial|united) )*(?:municipality|commune|hromada|settlement hromada|council|township|partido)$/i, "").replace(/-shi$/, "").trim();
/** Names of what is wider than a town, or only a part of one, whatever Wikidata calls its kind. */
const NOT_A_TOWN = /\b(county|canton of|province|region|districts?|prefecture|metropol\w*|agglomeration|islands|settlement|governorate|oblast|raion|regional)\b|\d|^municipality [a-z]{1,2}$|^central /i;

/** What an area is: a place with houses, a municipality around it, a part of a town, or something wider. */
function sortOf(area: Area, kinds: Kinds): "town" | "municipality" | "other" {
  const some = (of: Set<string>) => area.kinds.some((k) => of.has(k));
  if (!area.name || area.ended || some(kinds.parts) || NOT_A_TOWN.test(plainTown(area.name))) return "other";
  if (some(kinds.settlements)) return "town";
  return some(kinds.municipalities) || /^(City|Town) of /.test(area.name) ? "municipality" : "other";
}

/** The town of a thing: the nearest one going up from the areas it is in. Two different ones equally near: none. */
export function townOf(start: string[], areas: Map<string, Area>, kinds: Kinds): string | null {
  let level = [...new Set(start)];
  const seen = new Set(level);
  for (let i = 0; i < LEVELS && level.length; i++) {
    for (const sort of ["town", "municipality"] as const) {
      const names = [...new Set(level.flatMap((id) => { const a = areas.get(id); return a && sortOf(a, kinds) === sort ? [plainTown(a.name!)] : []; }))].filter(Boolean);
      if (names.length === 1) return names[0];
      if (names.length > 1) return null;
    }
    level = [...new Set(level.flatMap((id) => areas.get(id)?.up ?? []))].filter((id) => !seen.has(id));
    level.forEach((id) => seen.add(id));
  }
  return null;
}

const under = async (qids: string[]) => new Set((await sparql(`SELECT DISTINCT ?c WHERE { VALUES ?top { ${qids.map((q) => `wd:${q}`).join(" ")} } ?c wdt:P279* ?top }`)).map((r) => r.c));

export type City = { name: string; lat: number; lng: number; country: string };
export type Building = { qid: string; name: string; lat: number; lng: number; country: string };
const KM_SAID = 25, KM_NAMED = 8, KM_THERE = 1;
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => 111.2 * Math.hypot(a.lat - b.lat, (((a.lng - b.lng + 540) % 360) - 180) * Math.cos((a.lat * Math.PI) / 180));

/** Without an area that says it: a city of ours close by that its description names ("zoo in Perth"), or its own name when it is closer, else one whose middle is right there. */
export function cityBy(thing: Building, said: string, cities: City[]): string | null {
  const near = cities.filter((c) => c.country === thing.country && Math.abs(c.lat - thing.lat) < 0.3 && !/ district$/i.test(c.name))
    .map((c) => ({ name: c.name, km: km(c, thing) })).filter((c) => c.km <= KM_SAID).sort((a, b) => a.km - b.km);
  const plain = (x: string) => ` ${x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  // "South Perth" names Perth as well: the longest name is meant.
  const inside = (text: string, upTo: number) => near.filter((c) => c.km <= upTo && c.name.length > 3 && plain(text).includes(plain(c.name))).sort((a, b) => b.name.length - a.name.length || a.km - b.km)[0]?.name;
  return inside(said, KM_SAID) ?? inside(thing.name, KM_NAMED) ?? (near[0]?.km <= KM_THERE ? near[0].name : null);
}

/** What Wikidata says of each of them in a few words, in English. */
export async function textsOf(qids: string[]): Promise<Map<string, string>> {
  return new Map((await perItem(qids, '?i schema:description ?d FILTER(LANG(?d) = "en")')).map((r) => [r.i, r.d]));
}

/** The town of each of these things, for those where it is clear. */
export async function townsOf(qids: string[]): Promise<Map<string, string>> {
  const kinds: Kinds = {
    settlements: await under(["Q486972"]), municipalities: await under(["Q15284", "Q70208", "Q1115575"]),
    // Neighbourhoods, quarters, boroughs, districts and suburbs of a city, and the numbered blocks of a Japanese one.
    parts: await under(["Q123705", "Q2983893", "Q4286337", "Q5195043", "Q1195098", "Q149621", "Q188509", "Q5327369", "Q28754498", "Q3752524"]),
  };
  const start = new Map<string, string[]>(), areas = new Map<string, Area>();
  for (const { i, a } of await perItem(qids, "?i p:P131 ?s . ?s ps:P131 ?a ; a wikibase:BestRank . FILTER NOT EXISTS { ?s pq:P582 ?end }")) start.set(i, [...(start.get(i) ?? []), a]);
  const without = qids.filter((q) => !start.has(q));
  for (const { i, a } of await perItem(without, "?i wdt:P276 ?a")) start.set(i, [...(start.get(i) ?? []), a]);
  let next = [...new Set([...start.values()].flat())];
  for (let level = 0; level < LEVELS && next.length; level++) {
    for (const q of next) areas.set(q, { name: null, kinds: [], up: [] });
    for (const { i, k } of await perItem(next, "?i wdt:P31 ?k")) areas.get(i)!.kinds.push(k);
    for (const { i, a } of await perItem(next, "?i wdt:P131 ?a")) areas.get(i)!.up.push(a);
    for (const { i, n, l } of await perItem(next, '?i rdfs:label ?n BIND(LANG(?n) AS ?l) FILTER(LANG(?n) IN ("en", "mul"))')) if (l === "en" || !areas.get(i)!.name) areas.get(i)!.name = n;
    for (const { i } of await perItem(next, "?i wdt:P576 ?end")) areas.get(i)!.ended = true;
    // The 23 wards of Tokyo are municipalities of their own, but nobody calls Minato the town.
    for (const q of next) if (areas.get(q)!.kinds.includes("Q5327704")) areas.get(q)!.name = "Tokyo";
    // Where a town is found, nothing further up is needed.
    next = [...new Set(next.flatMap((q) => (sortOf(areas.get(q)!, kinds) === "town" ? [] : areas.get(q)!.up)))].filter((q) => !areas.has(q));
  }
  return new Map(qids.flatMap((q) => { const town = townOf(start.get(q) ?? [], areas, kinds); return town ? [[q, town] as const] : []; }));
}
