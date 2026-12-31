import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { clearTrackNames, type TrackName } from "../track-names.mts";
import { OVERTURE, type Bundle, type EntityInput } from "../types.mts";

/**
 * Karting tracks from Overture Maps places (see ../overture/karting.py), plus the tracks we add by
 * hand in ../curated/karting-extra.csv. Not OpenStreetMap: its licence would require sharing our own
 * track data on the same terms.
 */
export type Candidate = {
  id: string;
  confidence: number;
  addresses: { freeform?: string | null; locality?: string | null; country?: string | null }[] | null;
  names: { primary: string };
  taxonomy: { primary?: string | null } | null;
  websites: string[] | null;
  operating_status: string | null;
  bbox: { xmin: number; ymin: number };
};

const MIN_CONFIDENCE = 0.5;
const TRACK_TYPES = new Set(["go_kart_track", "go_kart_club"]);
const OTHER_TYPES = new Set(["race_track", "amusement_park", "fairgrounds", "sports_and_recreation", "sport_or_fitness_facility", ""]);
const NAME = /\bkart(s|ing)?\b|karting|kartbaan|kartbahn|kartcent|kartodrom|kartódrom|karthal|kartland|go[- ]?karts?\b|indoorkart|カート/i;
const WIDE = /\bkart|karting|kartbaan|race ?planet|k1 speed|coronel|raceway/i;
/** Shops, makers, leagues and party services that carry "kart" in the name. */
const NOT_A_TRACK = /shop|store|service|parts|magazine|league|party|parties|academy|manufactur|import|hire$|racing team/i;
const NOT_A_TRACK_TYPE = /shop|store|dealer|repair|manufact|school|restaurant|hotel|government|software|real_estate|printing|clothing|hospital|grocery|party|league/;

export function isTrack(row: Candidate): boolean {
  const type = row.taxonomy?.primary ?? "";
  const name = row.names.primary;
  const web = row.websites?.[0] ?? "";
  if (NOT_A_TRACK.test(name) || NOT_A_TRACK_TYPE.test(type)) return false;
  if (TRACK_TYPES.has(type)) return WIDE.test(name) || /kart/i.test(web);
  if (type === "park") return /karting/i.test(name);
  if (NAME.test(name) && OTHER_TYPES.has(type)) return true;
  return type === "race_track" && WIDE.test(name) && /kart/i.test(web + name);
}

const km = (a: Candidate, b: Candidate) => {
  const rad = Math.PI / 180;
  const x = (b.bbox.xmin - a.bbox.xmin) * rad * Math.cos(((a.bbox.ymin + b.bbox.ymin) / 2) * rad);
  return 6371 * Math.hypot(x, (b.bbox.ymin - a.bbox.ymin) * rad);
};

/** The website's host, where it belongs to the business and not to a social network or site builder. */
function host(row: Candidate): string {
  const h = (row.websites?.[0] ?? "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  return /facebook|instagram|google|linktr|wix|business/.test(h) ? "" : h;
}

/** One track per spot (400 m), and one per website within 2 km. The surest entry stays. */
export function withoutDoubles(rows: Candidate[]): Candidate[] {
  const cells = new Map<string, Candidate[]>();
  const kept: Candidate[] = [];
  for (const row of rows.toSorted((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id))) {
    const y = Math.round(row.bbox.ymin * 10), x = Math.round(row.bbox.xmin * 10);
    const near: Candidate[] = [];
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) near.push(...(cells.get(`${y + dy},${x + dx}`) ?? []));
    const site = host(row);
    if (near.some((o) => km(row, o) < 0.4 || (site !== "" && host(o) === site && km(row, o) < 2))) continue;
    cells.set(`${y},${x}`, [...(cells.get(`${y},${x}`) ?? []), row]);
    kept.push(row);
  }
  return kept;
}

const plain = (text: string | null | undefined) =>
  (text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Words that many streets share, so that they say nothing about which address it is. */
const STREET_WORDS = new Set(
  "avenida avenue calle carrer carretera contrada road route strada street strasse ulitsa prospekt poligono industrial estate".split(" "),
);

/** The same street and number, however they were written. */
function sameAddress(a: Candidate, b: Candidate): boolean {
  const x = plain(a.addresses?.[0]?.freeform), y = plain(b.addresses?.[0]?.freeform);
  if (x.length >= 8 && x === y) return true;
  const numbers = (s: string) => s.split(" ").filter((w) => /\d/.test(w)).sort().join(" ");
  if (!numbers(x) || numbers(x) !== numbers(y)) return false;
  const words = new Set(x.split(" ").filter((w) => w.length >= 4 && !/\d/.test(w) && !STREET_WORDS.has(w)));
  return y.split(" ").some((w) => words.has(w));
}

/**
 * Whether two entries further apart than withoutDoubles() looks are still one track: Overture often has
 * the same business twice with two pins. Branches of a chain share a name or a website, not an address.
 */
export function sameTrack(a: Candidate, b: Candidate): boolean {
  const country = (row: Candidate) => row.addresses?.[0]?.country ?? "";
  const far = km(a, b);
  if (far >= 10 || country(a) !== country(b)) return false;
  const x = plain(a.names.primary), y = plain(b.names.primary);
  // A track for children beside the big one is a track of its own.
  if (/\b(mini|junior)\b/.test(x) !== /\b(mini|junior)\b/.test(y)) return false;
  if (x === y) {
    if (far < 1.5 || sameAddress(a, b)) return true;
    const [s, t] = [a, b].map((row) => plain(row.addresses?.[0]?.locality));
    const noAddress = [a, b].some((row) => !plain(row.addresses?.[0]?.freeform));
    return noAddress && far < 5 && (!s || !t || s === t);
  }
  if (!sameAddress(a, b)) return false;
  if (host(a) !== "" && host(a) === host(b)) return true;
  const [less, more] = [x.split(" "), y.split(" ")].sort((p, q) => p.length - q.length);
  return far < 5 && less.length >= 2 && less.every((w) => more.includes(w));
}

/** The rows that are one track, together, the surest first. */
export function sameTracks(rows: Candidate[]): Candidate[][] {
  const group = rows.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  const byLatitude = rows.map((_, i) => i).sort((a, b) => rows[a].bbox.ymin - rows[b].bbox.ymin);
  for (let i = 0; i < byLatitude.length; i++) {
    for (let j = i + 1; j < byLatitude.length; j++) {
      const a = byLatitude[i], b = byLatitude[j];
      if (rows[b].bbox.ymin - rows[a].bbox.ymin > 0.1) break;
      if (sameTrack(rows[a], rows[b])) group[find(b)] = find(a);
    }
  }
  const groups = new Map<number, Candidate[]>();
  rows.forEach((row, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), row]));
  return [...groups.values()];
}

/** Indoor or outdoor only where the name or address of the website says so. People can suggest the rest. */
export function setting(row: Candidate): string | undefined {
  const text = `${row.names.primary} ${row.websites?.[0] ?? ""}`;
  return /indoor|e-?kart/i.test(text) ? "Indoor" : /outdoor/i.test(text) ? "Outdoor" : undefined;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function kartingBundle(rows: Candidate[], extra: Record<string, string>[], release: string, names: TrackName[] = []): Bundle {
  const tracks = withoutDoubles(rows.filter((row) => row.confidence >= MIN_CONFIDENCE && isTrack(row)));
  const entities: EntityInput[] = sameTracks(tracks).map((same) => {
    const [row] = same;
    const address = row.addresses?.[0];
    // What the surest entry doesn't say, another entry for the same track may.
    const first = <T,>(read: (r: Candidate) => T) => same.map(read).find(Boolean);
    const attributes: Record<string, unknown> = {
      city: first((r) => r.addresses?.[0]?.locality) || undefined,
      address: first((r) => r.addresses?.[0]?.freeform) || undefined,
      website: first((r) => r.websites?.[0]),
      setting: first(setting),
      closed: row.operating_status === "permanently_closed" ? "yes" : undefined,
    };
    return {
      qid: null, importKey: row.id, name: row.names.primary.trim(), lat: round(row.bbox.ymin), lng: round(row.bbox.xmin),
      aliases: [], attributes, countries: address?.country ? [address.country] : [],
    };
  });
  const merged = tracks.length - entities.length;
  for (const row of extra) {
    entities.push({
      qid: null, importKey: row.Key, name: row.Name, lat: Number(row.Latitude), lng: Number(row.Longitude), aliases: [],
      attributes: {
        city: row.Town, address: row.Address || undefined, website: row.Website || undefined,
        setting: row.Setting || undefined, closed: row.Closed || undefined, reopens: row.Reopens || undefined,
        approximate_position: row.Approximate === "yes" || undefined,
      },
      countries: [row.Country],
    });
  }
  return {
    catalogueKey: "karting_tracks",
    entityTypeKey: "karting_track",
    builtAt: new Date().toISOString(),
    source: OVERTURE,
    credit: {
      attribution: `Overture Maps Foundation places, release ${release}`,
      licence: "CDLA-Permissive-2.0, Apache-2.0 and CC0",
      sourceUrl: "https://docs.overturemaps.org/attribution/",
    },
    entities: clearTrackNames(entities, names),
    review: [`${entities.length} tracks from ${rows.length} candidates, ${extra.length} added by hand, ${merged} second entries left out`],
    keepWithoutCountry: true,
    similarNames: true,
    needsMigration: "transport_karting",
    expected: { min: 3500, max: 6000 },
  };
}

export async function buildKartingTracks(): Promise<Bundle> {
  const here = import.meta.dirname;
  const { release, rows } = JSON.parse(await readFile(path.join(here, "../overture/karting-candidates.json"), "utf8")) as {
    release: string; rows: Candidate[];
  };
  const curated = async <T,>(file: string) => parse(await readFile(path.join(here, "../curated", file), "utf8"), { columns: true, trim: true, skip_empty_lines: true }) as T[];
  return kartingBundle(rows, await curated<Record<string, string>>("karting-extra.csv"), release, await curated<TrackName>("karting-names.csv"));
}
