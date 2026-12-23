"use server";

import { getUser } from "@/lib/data";
import type { OwnResult } from "@/lib/own-lists";
import { readPlaces, type FoundPlace } from "@/lib/places";

// A free server for few searches, so one search is one tap, never while typing. PLACES_URL points at another one.
const URL_BASE = process.env.PLACES_URL ?? "https://photon.komoot.io";

/** Places and addresses in the whole world by name, from OpenStreetMap. Only the words somebody typed go out. */
export async function findPlaces(q: string): Promise<OwnResult<FoundPlace[]>> {
  const term = String(q).replace(/\s+/g, " ").trim().slice(0, 120);
  if (term.length < 2) return { ok: true, data: [] };
  if (!(await getUser())) return { ok: false, error: "Sign in again." };
  try {
    const res = await fetch(`${URL_BASE}/api?${new URLSearchParams({ q: term, limit: "8", lang: "en" })}`, { signal: AbortSignal.timeout(6000), next: { revalidate: 86_400 } });
    if (!res.ok) throw new Error(`places: ${res.status}`);
    return { ok: true, data: readPlaces(await res.json()) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "The map does not answer right now. Try again, or add it without a place." };
  }
}
