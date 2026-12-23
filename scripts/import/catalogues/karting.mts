import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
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

/** Indoor or outdoor only where the name or address of the website says so. People can suggest the rest. */
export function setting(row: Candidate): string | undefined {
  const text = `${row.names.primary} ${row.websites?.[0] ?? ""}`;
  return /indoor|e-?kart/i.test(text) ? "Indoor" : /outdoor/i.test(text) ? "Outdoor" : undefined;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function kartingBundle(rows: Candidate[], extra: Record<string, string>[], release: string): Bundle {
  const tracks = withoutDoubles(rows.filter((row) => row.confidence >= MIN_CONFIDENCE && isTrack(row)));
  const entities: EntityInput[] = tracks.map((row) => {
    const address = row.addresses?.[0];
    const attributes: Record<string, unknown> = {
      city: address?.locality || undefined,
      address: address?.freeform || undefined,
      website: row.websites?.[0],
      setting: setting(row),
      closed: row.operating_status === "permanently_closed" ? "yes" : undefined,
    };
    return {
      qid: null, importKey: row.id, name: row.names.primary.trim(), lat: round(row.bbox.ymin), lng: round(row.bbox.xmin),
      aliases: [], attributes, countries: address?.country ? [address.country] : [],
    };
  });
  for (const row of extra) {
    entities.push({
      qid: null, importKey: row.Key, name: row.Name, lat: Number(row.Latitude), lng: Number(row.Longitude), aliases: [],
      attributes: {
        city: row.Town, setting: row.Setting || undefined, closed: row.Closed || undefined,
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
    entities,
    review: [`${tracks.length} tracks from ${rows.length} candidates, ${extra.length} added by hand`],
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
  const extra = parse(await readFile(path.join(here, "../curated/karting-extra.csv"), "utf8"), { columns: true, trim: true, skip_empty_lines: true });
  return kartingBundle(rows, extra as Record<string, string>[], release);
}
