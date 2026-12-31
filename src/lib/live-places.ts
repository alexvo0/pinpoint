import "server-only";
import { readGeoapify, type FoundPlace } from "@/lib/places";

// The map while somebody types. The free search of OpenStreetMap forbids that, so this asks Geoapify (OpenStreetMap data, results
// may be kept): 3,000 questions a day for free, five a second. Without a key, or once it is used up, people tap "Search the map".
const KEY = process.env.PLACES_LIVE_KEY, AT = process.env.PLACES_LIVE_URL ?? "https://api.geoapify.com";
/** After a refusal it is left alone for a while, instead of making everybody wait for the next one. */
let restUntil = 0;
export const liveOn = () => !!KEY && Date.now() > restUntil;

/** Places, addresses or cities that begin like this. Only the words go out. Null when it can't be asked now. */
export async function livePlaces(q: string, type: "amenity" | "city" | null = null): Promise<FoundPlace[] | null> {
  if (!KEY || !liveOn()) return null;
  try {
    const res = await fetch(`${AT}/v1/geocode/autocomplete?${new URLSearchParams({ text: q, format: "json", lang: "en", limit: "6", ...(type && { type }), apiKey: KEY })}`, { signal: AbortSignal.timeout(2500), next: { revalidate: 86_400 } });
    // The address holds the key, so it never goes into an error.
    if (!res.ok) { restUntil = Date.now() + (res.status === 429 ? 10 : 1) * 60_000; console.error(`live places: ${res.status}`); return null; }
    return readGeoapify(await res.json());
  } catch (e) { restUntil = Date.now() + 60_000; console.error(`live places: ${e instanceof Error ? e.name : "failed"}`); return null; }
}
