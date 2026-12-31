import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EntityInput } from "./types.mts";

/**
 * What a chain calls each of its own branches: "Liverpool Street" for Unit 25 The Concourse (Alex, 31 Dec 2026). McDonald's says so
 * in its own restaurant finder, and All the Places (CC0) collects that each week. Its finder in the United States, Germany, Austria and
 * Poland has no names, so there the street stays.
 */
export type Official = { country: string; name: string; address: string; lat: number | null; lng: number | null };
type Feature = { geometry: { coordinates: [number, number] } | null; properties: Record<string, string | undefined> };

const STREETS_ONLY = new Set(["US", "DE", "AT", "PL", "UA", /* only petrol stations with a number */ "AE", /* pinned in other towns */ "PH"]);
/** The name in its source is a chain, a sort of counter or a code, not a branch. */
const NOT_A_BRANCH = /mc ?caf|dessert|postre|quiosque|kiosk|kiosco|\bCK ?\d?\b|office|delivery kitchen|staff restaurant/i;

export function official(files: { country?: string; features: Feature[] }[]): Official[] {
  return files.flatMap(({ country, features }) => features.flatMap(({ geometry, properties: p }) => {
    const name = p.branch || p.name, at = p["addr:country"] || country;
    if (!name || !at || p.brand === "McCafé" || NOT_A_BRANCH.test(name)) return [];
    const [lng, lat] = geometry?.coordinates ?? [null, null];
    return [{ country: at, name, address: p["addr:full"] || p["addr:street_address"] || "", lat, lng }];
  }));
}

export const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const SMALL = new Set("of the at and on in upon by de la le les du des da do dos das del di d l en van der den het op aan te sur".split(" "));
const CAPITALS = new Set("BP CBD M&S KFC DFO UK II III IV VI VIII XL TKO IKEA ZAC NEC BBC RAI NDSM A&E".split(" "));
/** "NEWTON ABBOT - THE GRANDSTAND" becomes "Newton Abbot - The Grandstand"; anything not all in capitals is left alone. */
function readable(s: string): string {
  if (s !== s.toUpperCase() || s === s.toLowerCase()) return s;
  return s.split(" ").map((w, i) => (CAPITALS.has(w) || /\d/.test(w) ? w : i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.toLowerCase().replace(/(^|[-/('’.])\p{L}/gu, (x) => (/^['’]/.test(x) ? x : x.toUpperCase())))).join(" ").replace(/\b(O|D|L)(['’])(\p{L})/gu, (_, a: string, q: string, b: string) => a + q + b.toUpperCase());
}

/** These say nothing without the town in front: "Almere Centrum", "Coffs Harbour North". */
const VAGUE = /^(?:(?:city|town|new|old)? ?(?:cent(?:er|re|rum|ro|ral|raal)|city|town|cbd|north|south|east|west|noord|zuid|oost|west|nord|sud|est|ouest|norte|sur|norra|sodra|stad|airport|station|gare|drive|high street|hoofdstraat|markt|grote markt|mall|retail park|services|asda|tesco|leisure park|main street|bypass|bridge|park|gate|road|hill|green|quay|one|two|i{1,3}|\d+))$/;

const EMPTY = /^(?:mcdrive|automac|highway|shop|hub|express|london|n ireland|mall|drive|centre|center|centrum|centro)$/;

/** The name as people say it, without what only the chain needs, and without the town, which stands below it in the app. */
export function branchName(raw: string, city: string | null, country: string): string | null {
  let s = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  s = s.replace(/^opening soon:? /i, "").replace(/^WM /, "Walmart ").replace(/ - (?:ex wendys|relo|london)$/i, "").replace(/ Fs$/, "").replace(/^(?:restaurant |restauracja )?mc ?donald['’`]?s\b[\s\-–:|]*/i, "").replace(/^Sat: /, "");
  // "(Relo)", "(Drive)", "DT", "- BES" of the shop codes, "NSW".
  s = s.replace(/\s*\((?:relo\w*|drive(?:[- ]?thru)?|in-?store|instore|mall|tourist store|dt|fc|a\d+)\)/gi, "").replace(/[\s\-–]*\b(?:DT|Dt|D\/T|Drive[- ]?Thr(?:u|ough)|Relo)\b\.?/g, "").replace(/\s*\bMsa\b|\s*\bMSA\b/g, " Services");
  if (["BR", "AR", "MX", "CL", "CO", "EC", "PE", "UY", "VE"].includes(country)) s = s.replace(/^[A-Z]{3} ?- ?/, "").replace(/^[A-Z]{3} ?- ?/, "").replace(/ ?- ?[A-Z]{3}\d?$/, "");
  if (country === "AU") s = s.replace(/ (?:nsw|vic|qld|wa|sa|act|tas|nt)$/i, "");
  s = readable(s).replace(/\bASDA\b/g, "Asda").replace(/ _ /g, " - ").replace(/^[\s\-–,.:/]+|[\s\-–,:/]+$/g, "").trim();
  if (!["GB", "IE", "AU", "NZ", "CA", "ZA"].includes(country)) s = s.replace(/ (?:Mc)?Drive(?:[- ]?in)?$/, "");
  if (city) {
    const town = plain(city), whole = plain(s);
    if (whole.startsWith(`${town} `)) {
      // As many words of the name as the town has, counted without accents and signs.
      let i = 0; while (i < s.length && plain(s.slice(0, i)) !== town) i++;
      const rest = s.slice(i).replace(/^[\s\-–,:/]+/, "").trim();
      if (rest && !VAGUE.test(plain(rest)) && plain(rest.split(/ [-–] /)[0]).length > 3) s = rest;
      else s = `${s.slice(0, i)} ${rest}`.trim();
    }
  }
  s = s.replace(/\s+-\s*|\s*-\s+/g, " - ");
  // "Bath 2" and "McDrive" say nothing.
  if (EMPTY.test(plain(s)) || (city && new RegExp(`^${plain(city)} \\d$`, "u").test(plain(s)))) return null;
  const letters = [...s].filter((c) => /\p{L}/u.test(c));
  return letters.length > 2 && letters.filter((c) => /\p{Script=Latin}/u.test(c)).length > letters.length / 2 && s.length <= 42 && !s.includes("\ufffd") ? s[0].toUpperCase() + s.slice(1) : null;
}

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_000, (a.lng - b.lng) * 111_000 * Math.cos((a.lat * Math.PI) / 180));
const words = (s: string) => new Set(plain(s).split(" ").filter((w) => w.length > 3 && !/^(?:shop|unit|roads?|streets?|corner|drive|avenue|centre|center|shopping|corner|south|africa|north|main|mall|gauteng|western|eastern|cape|kwazulu|natal|limpopo|mpumalanga|province)$/.test(w)));

/** Each of our places with the official one it is: the nearest within 250 m, or by address where the finder gives no spot. */
export function match(places: EntityInput[], all: Official[]): Map<string, Official> {
  const found = new Map<string, Official>(), grid = Map.groupBy(all.filter((o) => o.lat !== null), (o) => `${Math.floor(o.lat! * 100)},${Math.floor(o.lng! * 100)}`);
  const pairs: { p: EntityInput; o: Official; far: number }[] = [];
  for (const p of places) for (const d of [-1, 0, 1]) for (const r of [-1, 0, 1]) for (const o of grid.get(`${Math.floor(p.lat! * 100) + d},${Math.floor(p.lng! * 100) + r}`) ?? []) {
    const far = metres(p as { lat: number; lng: number }, o as { lat: number; lng: number });
    if (far < 250) pairs.push({ p, o, far });
  }
  const used = new Set<Official>();
  for (const { p, o } of pairs.sort((a, b) => a.far - b.far)) if (!found.has(p.importKey!) && !used.has(o)) { found.set(p.importKey!, o); used.add(o); }

  const bare = Map.groupBy(all.filter((o) => o.lat === null), (o) => o.country);
  for (const [country, list] of bare) {
    const seen = new Map<string, number>(), theirs = list.map((o) => words(`${o.address} ${o.name}`));
    for (const w of theirs) for (const x of w) seen.set(x, (seen.get(x) ?? 0) + 1);
    const good: { p: EntityInput; o: Official; score: number }[] = [];
    for (const p of places) {
      if (p.countries?.[0] !== country) continue;
      const ours = words(String(p.attributes?.address ?? "")), town = words(String(p.attributes?.city ?? ""));
      const scores = list.map((o, i) => {
        const street = [...ours].filter((x) => theirs[i].has(x)).reduce((n, x) => n + 1 / seen.get(x)!, 0), near = [...town].some((x) => theirs[i].has(x));
        return { o, score: near ? street : street / 8 };
      }).sort((a, b) => b.score - a.score);
      if (scores[0].score >= 0.12 && scores[0].score > 1.5 * scores[1].score) good.push({ p, ...scores[0] });
    }
    for (const { p, o } of good.sort((a, b) => b.score - a.score)) if (!found.has(p.importKey!) && !used.has(o)) { found.set(p.importKey!, o); used.add(o); }
  }
  return found;
}

const PLACE = /\b(?:shopping|retail|leisure|designer|outlet|services|centre|center|mall|plaza|arcade|station|airport|galleria|square|village|winkelcentrum|crossing)\b/i;
const NUMBERED = /\b(?:unit|units|shop|kiosk|suite|lot|store|level|food court|fc|local|street|road|rd|st|ave|dr|way|hwy)\b|\d/i;
/** Without an official name: the shopping centre or station that the address names. "Unit 3, Chilwell Retail Park, Nottingham Rd" is "Chilwell Retail Park". */
export function placeInAddress(address: string): string | null {
  const part = address.split(",").map((x) => x.trim()).find((x) => PLACE.test(x) && !NUMBERED.test(x) && x.split(" ").length > 1 && x.length <= 40 && !/mcdonald/i.test(x) && !/^(?:shopping|retail|the) (?:centre|center|park|mall)$|^\w+ (?:centre|center)$/i.test(x));
  return part && part !== address ? part : null;
}

/** "Unit 3 Hanworth Trading Estate" is "Hanworth Trading Estate"; the number still stands in the address below it. */
export function withoutUnit(address: string): string | null {
  const m = /^(?:units?|shops?|suite|kiosk|lot)\b[\s.:]*(?:no\.?\s*)?[\dA-Z][\w/&-]*(?:\s*(?:&|and|-|\/)\s*[\dA-Z]\w*)*[\s,]+(.*)$/i.exec(address);
  const rest = m?.[1].split(",")[0].trim();
  return rest && /\p{L}{4}/u.test(rest) && !/^(?:unit|shop|the concourse|food court|level)/i.test(rest) ? rest : null;
}

export function officialNames(places: EntityInput[], all: Official[]): Record<string, string> {
  const by = match(places, all), names = new Map<EntityInput, string>();
  const alone = new Map([...Map.groupBy(places, (p) => `${p.countries?.[0]} ${plain(String(p.attributes?.city ?? ""))}`)].map(([k, v]) => [k, v.length]));
  for (const p of places) {
    const o = by.get(p.importKey!), country = p.countries?.[0] ?? "", address = String(p.attributes?.address ?? "");
    const city = String(p.attributes?.city ?? ""), inside = country === "US" ? null : placeInAddress(address);
    let name: string | null = (o && !STREETS_ONLY.has(country) && branchName(o.name, city || null, country)) || inside;
    // The town alone will do where there is one, but a street or a shopping centre says more.
    if (name && plain(name) === plain(city)) name = inside ?? (alone.get(`${country} ${plain(city)}`) === 1 && !PLACE.test(address) ? name : null);
    if (!name && country !== "US") name = withoutUnit(address);
    if (name && plain(name) !== plain(address)) names.set(p, name);
  }
  // Two of one name in one town would be worse than two streets.
  const same = Map.groupBy(names, ([p, name]) => `${p.countries?.[0]} ${plain(String(p.attributes?.city ?? ""))} ${plain(name)}`);
  for (const group of same.values()) if (group.length > 1) for (const [p] of group) names.delete(p);
  return Object.fromEntries([...names].map(([p, name]) => [p.importKey!, name]));
}

/** The newest files of All the Places, kept in overture/finder/ (not committed): delete that folder for fresh ones. */
export async function readFinder(): Promise<Official[]> {
  const dir = path.join(import.meta.dirname, "overture/finder"), get = async (url: string) => {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    return answer.text();
  };
  await mkdir(dir, { recursive: true });
  const kept = async (file: string, url: () => Promise<string>) => {
    const at = path.join(dir, file), there = await readFile(at, "utf8").catch(() => null);
    if (there !== null) return there;
    const text = await get(await url());
    await writeFile(at, text);
    return text;
  };
  const run = JSON.parse(await kept("latest.json", async () => "https://data.alltheplaces.xyz/runs/latest.json")) as { stats_url: string };
  const { results } = JSON.parse(await kept("results.json", async () => run.stats_url)) as { results: { spider: string; features: number }[] };
  const spiders = results.filter((r) => /^mcdonalds(?:_|$)/.test(r.spider) && r.features > 0).map((r) => r.spider);
  const files = await Promise.all(spiders.map(async (s) => {
    const text = await kept(`${s}.geojson`, async () => run.stats_url.replace("stats/_results.json", `output/${s}.geojson`));
    return { country: /_(..)$/.exec(s)?.[1].toUpperCase(), features: (JSON.parse(text) as { features: Feature[] }).features };
  }));
  return official(files);
}
