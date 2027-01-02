import { cacheLife, cacheTag } from "next/cache";
import { CATALOGUE } from "@/lib/shared";
import { publicClient } from "@/lib/supabase/public";
import type { createClient } from "@/lib/supabase/server";

// Which country a part of a list is in: for the flag beside a state or city, and for what a whole list says of itself.

type Db = Awaited<ReturnType<typeof createClient>>;
export type Country = { id: number; code: string; name: string };
/** The country a whole list is in, said when a part of it stands below. */
export type Scope = { name: string; code: string };

/** The same for everybody and it hardly ever changes, so no page waits for it twice. */
async function sharedCountries(placeIds: number[]): Promise<[number, Country][]> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife({ stale: 300, revalidate: 86_400, expire: 7 * 86_400 });
  return [...await readCountries(publicClient() as unknown as Db, placeIds)];
}
export async function countriesOf(db: Db, placeIds: number[]): Promise<Map<number, Country>> {
  const ids = [...new Set(placeIds)].sort((a, b) => a - b);
  if (!ids.length) return new Map();
  // A page without its flags is better than no page.
  try { return new Map(await sharedCountries(ids)); } catch { return readCountries(db, ids).catch(() => new Map()); }
}
async function readCountries(db: Db, placeIds: number[]): Promise<Map<number, Country>> {
  const { data: up, error } = await db.from("containment_closure").select("descendant_id,ancestor_id")
    .in("descendant_id", placeIds).eq("kind", "geographic");
  if (error) throw new Error(error.message);
  const links = (up ?? []) as { descendant_id: number; ancestor_id: number }[];
  if (!links.length) return new Map();
  const { data, error: wrong } = await db.from("entities").select("id,natural_key,canonical_name,t:entity_types!inner(key)")
    .in("id", [...new Set(links.map((l) => l.ancestor_id))]).in("t.key", ["country", "territory"]);
  if (wrong) throw new Error(wrong.message);
  const found = new Map(((data ?? []) as unknown as { id: number; natural_key: string; canonical_name: string }[])
    .map((c) => [c.id, { id: c.id, code: c.natural_key, name: c.canonical_name }]));
  return new Map(links.flatMap((l) => (found.has(l.ancestor_id) ? [[l.descendant_id, found.get(l.ancestor_id)!] as const] : [])));
}

/** The same parts, each with the flag of its country. */
export async function withFlags<T extends { id: string | number; code?: string | null }>(db: Db, parts: T[]): Promise<(T & { code: string | null })[]> {
  const found = await countriesOf(db, parts.filter((p) => !p.code).map((p) => Number(p.id)));
  return parts.map((p) => ({ ...p, code: p.code || (found.get(Number(p.id))?.code ?? null) }));
}

/** The country of each list, when all of it is in the country of the parts shown below it. All over the world goes without saying (Alex, 2 Jan 2027). */
export async function scopesOf(db: Db, lists: { id: number; total: number; parts: number[] }[]): Promise<Map<number, Scope>> {
  const shown = lists.filter((l) => l.parts.length);
  if (!shown.length) return new Map();
  const countries = await countriesOf(db, shown.flatMap((l) => l.parts));
  const homes = [...new Set([...countries.values()].map((c) => c.id))];
  const { data } = homes.length
    ? await db.from("list_place_counts").select("list_id,place_id,members").in("list_id", shown.map((l) => l.id)).in("place_id", homes) : { data: [] };
  const counts = (data ?? []) as { list_id: number; place_id: number; members: number }[];
  return new Map(shown.flatMap((l) => {
    const home = l.parts.map((p) => countries.get(p)).find((c) => c && counts.some((r) => r.list_id === l.id && r.place_id === c.id && r.members >= l.total));
    return home ? [[l.id, { name: home.name, code: home.code }] as const] : [];
  }));
}
