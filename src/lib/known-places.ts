import "server-only";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import type { KnownPlace } from "@/lib/own-lists";
import { cellPath, cellsAround, cityIn, INDEX_FILE, matchPlaces, plainWords, searchPlaces, searchRow, toKnown, type PlaceIndex, type PlaceRow, type SearchRow } from "@/lib/place-files";

const FILES = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/places`;
const open = promisify(gunzip);

async function readIndex(): Promise<PlaceIndex | null> {
  const res = await fetch(`${FILES}/${INDEX_FILE}`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) });
  // Before the first load there is none, and storage says so with a 400.
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`places: ${res.status} for the index`);
  return res.json();
}

// Opened files stay in memory while this server lives, the last used ones. A place takes about 400 bytes there.
const ROOM = 200_000;
const kept = new Map<string, Promise<SearchRow[]>>();
const size = new Map<string, number>();
async function read(path: string): Promise<SearchRow[]> {
  // A file never changes under its name, so the cache all servers share may keep it: that saves fetching it again.
  const res = await fetch(`${FILES}/${path}`, { next: { revalidate: 30 * 86_400 }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`places: ${res.status} for ${path}`);
  return (JSON.parse((await open(Buffer.from(await res.arrayBuffer()))).toString()) as PlaceRow[]).map(searchRow);
}
function file(path: string): Promise<SearchRow[]> {
  const have = kept.get(path) ?? read(path).then((rows) => {
    size.set(path, rows.length);
    let all = [...size.values()].reduce((a, b) => a + b, 0);
    for (const old of [...kept.keys()]) {
      if (all <= ROOM) break;
      if (old === path || !size.has(old)) continue;
      all -= size.get(old)!; size.delete(old); kept.delete(old);
    }
    return rows;
  });
  kept.delete(path); kept.set(path, have);
  have.catch(() => { if (kept.get(path) === have) kept.delete(path); });
  return have;
}

/** The city a name is about, when it is one of those we have places of, with what else it says: "Yoga in Amsterdam". */
export async function cityNamed(name: string): Promise<{ name: string; lat: number; lng: number; rest: string } | null> {
  const got = await readIndex().then((x) => x && cityIn(name, x.cities), () => null);
  return got && { name: got.city.name, lat: got.city.lat, lng: got.city.lng, rest: got.rest };
}

/** Places by name or by what they are ("yoga"): in the city the words name, else in that of the list, else around `near`. */
export async function knownPlaces(q: string, list: string, near: { name: string; lat: number; lng: number } | null): Promise<KnownPlace[]> {
  const index = await readIndex();
  if (!index) return [];
  const named = cityIn(q, index.cities), about = named ? null : cityIn(list, index.cities);
  const at = named?.city ?? about?.city ?? near, words = named ? named.rest : q;
  if (!at || !words) return [];
  const rows = (await Promise.all(cellsAround(index, at.lat, at.lng).map((c) => file(cellPath(index.release, c))))).flat();
  return searchPlaces(rows, words, at).map((r) => toKnown(r, at.name));
}

/** The cities whose places we have. */
export const placeCities = async (): Promise<string[]> => ((await readIndex())?.cities ?? []).map((c) => c.name).sort((a, b) => a.localeCompare(b));
/** The place each of these names is in one of those cities, null for a name we don't find. Null for all when the city is not one of them. */
export async function placesNamed(names: string[], city: string): Promise<(KnownPlace | null)[] | null> {
  const index = await readIndex(), words = plainWords(city), at = index?.cities.find((c) => [c.name, ...(c.also ?? [])].some((n) => plainWords(n) === words));
  if (!index || !at) return null;
  const rows = (await Promise.all(cellsAround(index, at.lat, at.lng).map((c) => file(cellPath(index.release, c))))).flat();
  return matchPlaces(rows, names, at).map((r) => r && toKnown(r, at.name));
}
