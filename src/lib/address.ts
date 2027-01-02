// Somebody pastes the address as a map gives it: "70 E Garfield Blvd, Chicago, IL 60615, United States". Ours says "70 E Garfield"
// in Chicago, and a search wants every word. So when nothing has all of them, the parts that two maps write in their own way go.

const WAYS = new Set("street st str road rd avenue ave av avenida avda boulevard blvd bd drive dr lane ln highway hwy parkway pkwy place pl square sq court ct terrace terr circle cir route rte expressway expy freeway fwy turnpike tpke ul ulica".split(" "));
const WINDS = new Set("n s e w ne nw se sw north south east west northeast northwest southeast southwest".split(" "));
const ALSO_LANDS = "usa|us|u.s.|u.s.a.|united states of america|uk|u.k.|england|scotland|wales|northern ireland|great britain|nederland|holland|the netherlands|belgië|belgique|deutschland|österreich|schweiz|suisse|españa|italia|polska|česko|czech republic|turkey|türkiye|sverige|norge|danmark|suomi|brasil|méxico|uae|hong kong|macau|taiwan".split("|");
const STATES = new Set("alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|west virginia|wisconsin|wyoming|ontario|quebec|british columbia|alberta|manitoba|nova scotia|new south wales|victoria|queensland|western australia|south australia|tasmania|western cape|eastern cape|gauteng|kwazulu-natal".split("|"));
let lands: Set<string> | null = null;
function isLand(x: string) {
  if (!lands) {
    lands = new Set(ALSO_LANDS);
    const names = new Intl.DisplayNames("en", { type: "region", fallback: "none" }), az = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const a of az) for (const b of az) { const n = names.of(a + b); if (n) lands.add(n.toLowerCase()); }
  }
  return lands.has(x.toLowerCase());
}
/** State and zip, and the codes of Britain and Canada. Those of other countries are only numbers, or stand before the town. */
const ZIP = /\b[A-Z]{2,3} \d{4,5}(?:-\d{4})?\b|\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b|\b(?:[A-Z]{2} )?[A-Z]\d[A-Z] ?\d[A-Z]\d\b/g;
const DUTCH = /(?<=\S\s)\b\d{4} ?[A-Z]{2}\b/g, ROOM = /(?:\b(?:suite|ste|unit|apt|floor|fl|shop)\.? ?|#)[\p{L}\d-]+/giu;
const words = (x: string) => x.replace(/[.()"“”]/g, " ").split(/\s+/).filter(Boolean);
/** The town out of "75002 Paris", "1012 LG Amsterdam", "Chicago" or "Milano MI". */
const townOf = (x: string) => words(x.replace(ROOM, " ").replace(ZIP, " ").replace(/^\d{4} ?[A-Z]{2}\b/, " ")).filter((w) => !/\d/.test(w)).join(" ").replace(/(?<=\p{L}{3,} )[A-Z]{2}$/u, "").trim();

/** The number and the words of a street that two maps agree on, without "Blvd", "E" or a postcode. Null without a number. */
function streetOf(x: string): { number: string; name: string } | null {
  const all = words(x.replace(ROOM, " ")), at = all.findIndex((w) => /^\d+\p{L}?(?:[-–/]\d*\p{L}?)?$/u.test(w));
  if (at < 0) return null;
  const rest = all.filter((_, i) => i !== at), bare = (w: string) => w.toLowerCase();
  const short = rest.filter((w) => !WAYS.has(bare(w)) && !WINDS.has(bare(w)) && w.length > 1), kept = short.length ? short : rest.filter((w) => !WAYS.has(bare(w)) || rest.length === 1);
  // Friedrichstraße, Friedrichstr. and Friedrichstrasse.
  const name = kept.map((w) => w.replace(/(?<=\p{L}{3})(?:stra(?:ß|ss)e|str)$/iu, "")).slice(0, 5).join(" ");
  return name.length > 1 ? { number: all[at].match(/^\d+/)![0], name } : null;
}

/**
 * What to look for instead, the most exact first, when nothing has all the words of an address: the street with its number and town,
 * then the name that stood before it, then others in that street. Empty when what somebody typed is no address.
 */
export function addressTries(typed: string): string[] {
  const parts = typed.replace(/\s+/g, " ").split(/[,\n;·]/).map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1 && isLand(parts.at(-1)!)) parts.pop();
  const out: string[] = [], add = (...x: (string | undefined)[]) => { const q = x.filter(Boolean).join(" ").trim(); if (q && !out.includes(q) && q !== typed.trim()) out.push(q); };
  if (parts.length === 1) {
    let x = parts[0];
    const all = x.split(" ");
    for (const n of [3, 2, 1]) if (all.length > n + 2 && isLand(all.slice(-n).join(" "))) { x = all.slice(0, -n).join(" "); break; }
    const clean = x.replace(ZIP, " ").replace(DUTCH, " "), street = streetOf(clean);
    // With nothing cut off it would ask the same again: "Blade Runner 2049".
    if (street && words(`${street.number} ${street.name}`).join("").length < words(parts[0]).join("").length) add(street.number, street.name);
    return out;
  }
  // "Calle Mayor, 12" and "Via Garibaldi, 9" have the number apart.
  const apart = parts.findIndex((p, i) => i > 0 && /^\d{1,4} ?\p{L}?$/u.test(p) && !/\d/.test(parts[i - 1]));
  if (apart > 0) parts.splice(apart - 1, 2, `${parts[apart - 1]} ${parts[apart]}`);
  // "IL 60615" is no street.
  const at = parts.findIndex((p) => streetOf(p.replace(ZIP, " ")) !== null), street = at < 0 ? null : streetOf(parts[at])!;
  if (!street) return out;
  const after = parts.slice(at + 1).map((p) => ({ coded: /\d/.test(p.replace(ROOM, " ")), town: townOf(p) })).filter((p) => p.town && !/^[A-Z]{2,3}$/.test(p.town) && !STATES.has(p.town.toLowerCase()));
  const town = (after.find((p) => p.coded) ?? after.at(-1))?.town, name = at > 0 ? parts[0] : undefined;
  add(street.number, street.name, town);
  if (name) { add(name, town); add(name); }
  if (town) add(street.name, town);
  return out;
}

/** "170 E Garfield" has the letters of "70 Garfield" too, but it is another house. For what has no such number in it nothing can be said. */
export function otherHouse(q: string, text: string): boolean {
  const n = /^\d+(?= )/.exec(q)?.[0];
  return !!n && text.includes(n) && !new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text);
}

/** The first of these questions that has an answer. At most three, one after the other. */
export async function firstTry<T>(typed: string, ask: (q: string) => Promise<T | null>): Promise<{ q: string; got: T } | null> {
  for (const q of addressTries(typed).slice(0, 3)) { const got = await ask(q); if (got) return { q, got }; }
  return null;
}
