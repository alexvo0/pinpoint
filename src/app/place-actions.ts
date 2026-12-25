"use server";

import { getUser } from "@/lib/data";
import type { OwnResult } from "@/lib/own-lists";
import { isAbout, readNominatim, readPhoton, withoutKind, type FoundPlace } from "@/lib/places";
import { APP_NAME, SITE_URL } from "@/lib/site";

// OpenStreetMap's own search, free for few searches: at most one a second for the whole app, never while somebody types, and it
// must say which app asks (https://operations.osmfoundation.org/policies/nominatim/). PLACES_URL points at another one, or "off" stops it.
const FIRST = process.env.PLACES_URL ?? "https://nominatim.openstreetmap.org";
// Asked only when the first doesn't answer. Busy since December 2026, so it can't be the only one.
const SPARE = process.env.PLACES_SPARE_URL ?? "https://photon.komoot.io";

async function ask(url: string, wait: number): Promise<unknown> {
  const res = await fetch(url, { headers: { "User-Agent": `${APP_NAME} (${SITE_URL})` }, signal: AbortSignal.timeout(wait), next: { revalidate: 86_400 } });
  if (!res.ok) throw new Error(`places: ${res.status} from ${new URL(url).host}`);
  return res.json();
}
const first = async (q: string) => readNominatim(await ask(`${FIRST}/search?${new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: "8", "accept-language": "en" })}`, 5000));
const spare = async (q: string) => readPhoton(await ask(`${SPARE}/api?${new URLSearchParams({ q, limit: "8", lang: "en" })}`, 5000));

async function look(q: string): Promise<FoundPlace[]> {
  const found = await first(q), short = withoutKind(q);
  if (!short || isAbout(q, found)) return found;
  await new Promise((r) => setTimeout(r, 1000));
  const more = await first(short).catch(() => []);
  return more.length ? more : found;
}

/** Places and addresses in the whole world by name, from OpenStreetMap. Only the words somebody typed go out. */
export async function findPlaces(q: string): Promise<OwnResult<FoundPlace[]>> {
  const term = String(q).replace(/\s+/g, " ").trim().slice(0, 120);
  if (term.length < 2) return { ok: true, data: [] };
  if (!(await getUser())) return { ok: false, error: "Sign in again." };
  for (const search of [...(FIRST === "off" ? [] : [look]), ...(SPARE === "off" ? [] : [spare])]) {
    try { return { ok: true, data: await search(term) }; } catch (e) { console.error(e); }
  }
  return { ok: false, error: "The map does not answer right now. Try again, or add it without a place." };
}
