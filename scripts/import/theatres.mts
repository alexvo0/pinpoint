import { writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * The theatres somebody can find when they log a musical: names from Wikidata (CC0), with the city they are in from the
 * populated places of Natural Earth (public domain). Writes the migration that fills `log_choices`. Run once:
 *   node scripts/import/theatres.mts
 * To add newer ones later, give OUT a new name; what is there already stays as it is.
 */
const OUT = path.join(import.meta.dirname, "../../supabase/migrations/20261224110100_theatres.sql");
const API = "https://www.wikidata.org/w/api.php";
const PLACES = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places.geojson";
/** Theatres and opera houses, and how many of the best linked ones. */
const CLASSES: [qid: string, most: number][] = [["Q24354", 5000], ["Q153562", 1000]];
const PAGE = 500;

type Theatre = { qid: string; name: string; lat: number | null; lng: number | null; order: number };
type City = { name: string; lat: number; lng: number; people: number };

/** One request at a time, and as long a wait as the server asks for. */
async function ask(params: Record<string, string>): Promise<Record<string, unknown>> {
  for (let tries = 0; tries < 12; tries++) {
    const res = await fetch(`${API}?${new URLSearchParams({ ...params, format: "json", formatversion: "2", maxlag: "5" })}`, { headers: { "User-Agent": "catalogue-import/1.0 (Node.js)" } });
    const body = res.ok ? ((await res.json()) as Record<string, unknown>) : null;
    if (body && !body.error) return body;
    const wait = Number(res.headers.get("retry-after")) || 15;
    console.error(`Wikidata says ${body ? JSON.stringify(body.error).slice(0, 80) : res.status}, waiting ${wait}s`);
    await sleep((wait + 1) * 1000);
  }
  throw new Error("Wikidata keeps refusing. Try again later.");
}

type Page = { title: string; index: number; coordinates?: { lat: number; lon: number }[]; entityterms?: { label?: string[] } };
async function theatres(): Promise<Theatre[]> {
  const found = new Map<string, Theatre>();
  for (const [qid, most] of CLASSES) {
    for (let from = 0; from < most; from += PAGE) {
      let more: Record<string, string> | null = {}, last = false;
      // Names and places come in parts; `continue` says what is still missing of these 500.
      while (more) {
        const d: { query?: { pages?: Page[] }; continue?: Record<string, string> } = await ask({
          action: "query", generator: "search", gsrsearch: `haswbstatement:P31=${qid}`, gsrlimit: String(PAGE), gsroffset: String(from), gsrsort: "incoming_links_desc",
          prop: "coordinates|entityterms", colimit: "max", coprimary: "all", wbetterms: "label", wbetlimit: "max", uselang: "en", ...more,
        });
        for (const p of d.query?.pages ?? []) {
          const t: Theatre = found.get(p.title) ?? { qid: p.title, name: "", lat: null, lng: null, order: from + p.index };
          t.name ||= p.entityterms?.label?.[0] ?? "";
          if (p.coordinates?.[0]) { t.lat = p.coordinates[0].lat; t.lng = p.coordinates[0].lon; }
          t.order = Math.min(t.order, from + p.index);
          found.set(p.title, t);
        }
        const c = d.continue;
        last = !c;
        // Only the rest of this page here; the next page is a request of its own.
        more = c && ("cocontinue" in c || "wbetcontinue" in c) ? Object.fromEntries(Object.entries(c).filter(([k]) => k !== "gsroffset").map(([k, v]) => [k, String(v)])) : null;
      }
      console.error(`${qid}: ${from + PAGE}, ${found.size} in all`);
      if (last) break;
    }
  }
  return [...found.values()];
}

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return 6371 * Math.hypot(x, y);
};
/** The city somebody would call it: a big one reaches further than a small one. Null in between. */
function cityOf(t: Theatre, cities: City[]): string | null {
  if (t.lat === null || t.lng === null) return null;
  const at = { lat: t.lat, lng: t.lng };
  let best: string | null = null, most = 0;
  for (const c of cities) {
    if (Math.abs(c.lat - at.lat) > 0.4) continue;
    const d = km(at, c);
    if (d > 5 + Math.sqrt(c.people) / 150) continue;
    const pull = (c.people + 1000) / (d + 2) ** 2;
    if (pull > most) { most = pull; best = c.name; }
  }
  return best;
}

const geo = (await (await fetch(PLACES)).json()) as { features: { properties: { NAME: string; NAME_EN: string | null; LATITUDE: number; LONGITUDE: number; POP_MAX: number } }[] };
const cities = geo.features.map(({ properties: p }): City => ({ name: (p.NAME_EN || p.NAME).replace(/^New York City$/, "New York"), lat: p.LATITUDE, lng: p.LONGITUDE, people: Math.max(p.POP_MAX, 0) }));
const all = (await theatres()).filter((t) => t.name && !/^Q\d+$/.test(t.name) && t.name.length <= 120).sort((a, b) => a.order - b.order);
const text = (v: string | null) => (v === null ? "null" : `'${v.replace(/'/g, "''")}'`);
const rows = all.map((t) => `(${text(t.name)},${text(cityOf(t, cities))},'${t.qid}',${Math.max(1, 1000 - Math.floor(t.order / 5))})`);
await writeFile(OUT, `-- Theatres to find when somebody logs a musical: ${rows.length} names from Wikidata (CC0), cities by Natural Earth (public domain).
-- Made by scripts/import/theatres.mts.
insert into public.log_choices (field_key, entity_type_id, name, city, wikidata, weight)
select 'venue', t.id, v.name, v.city, v.wikidata, v.weight from public.entity_types t, (values
${rows.join(",\n")}
) v(name, city, wikidata, weight) where t.key = 'musical'
on conflict do nothing;
`);
console.error(`${rows.length} theatres`);
