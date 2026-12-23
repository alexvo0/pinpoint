import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { cookies, headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { publicClient } from "@/lib/supabase/public";
import { CATALOGUE, readExplore, shared, sharedExplore } from "@/lib/shared";

/** Holds only the id of the city found from the phone's location, for a few hours. Never the location itself. */
export const NEAR_COOKIE = "near";
export type City = { id: string; name: string };
/** from: the phone's location, the internet connection, or the city on your profile. */
export type NearCity = City & { from: "phone" | "connection" | "profile" };

const LIFE = { stale: 300, revalidate: 86400, expire: 604800 };

/** The city around a spot, or null far from any. The same for everybody, so cached. */
export async function cityAt(lat: number, lng: number): Promise<City | null> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().rpc("city_near", { p_lat: lat, p_lng: lng });
  if (error) throw new Error(error.message);
  return data as City | null;
}
async function cityById(id: string): Promise<City | null> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().from("entities").select("canonical_name").eq("id", Number(id)).eq("status", "active").maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id, name: data.canonical_name as string } : null;
}

export type MyPlace = { cityId: string | null; city: string | null; countryId: string | null; country: string | null; code: string | null; audience: Audience };
export type Audience = "private" | "friends" | "public";

/** What you chose to say about where you live. Null when signed out or when you chose nothing. */
export const getMyPlace = cache(async (): Promise<MyPlace | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return null;
  const { data } = await supabase.from("profile_places")
    .select("audience,city:entities!profile_places_city_id_fkey(id,canonical_name),country:entities!profile_places_country_id_fkey(id,canonical_name,natural_key)").maybeSingle();
  type E = { id: number; canonical_name: string; natural_key?: string } | null;
  const row = data as unknown as { audience: Audience; city: E; country: E } | null;
  return row && {
    audience: row.audience, cityId: row.city ? String(row.city.id) : null, city: row.city?.canonical_name ?? null,
    countryId: row.country ? String(row.country.id) : null, country: row.country?.canonical_name ?? null, code: row.country?.natural_key ?? null,
  };
});

/** Where somebody is now, as a city. Null when nothing tells, and then the app asks for the location only after a tap. */
export const getNearCity = cache(async (): Promise<NearCity | null> => {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  const id = jar.get(NEAR_COOKIE)?.value;
  if (id && /^\d{1,18}$/.test(id)) {
    const city = await cityById(id).catch(() => null);
    if (city) return { ...city, from: "phone" };
  }
  // Vercel says roughly where the connection comes from. A tenth of a degree is plenty for a city and keeps the cache small.
  const spot = [h.get("x-vercel-ip-latitude"), h.get("x-vercel-ip-longitude")].map((v) => (v ? Math.round(Number(v) * 10) / 10 : NaN));
  if (spot.every(Number.isFinite)) {
    const city = await cityAt(spot[0], spot[1]).catch(() => null);
    if (city) return { ...city, from: "connection" };
  }
  const mine = await getMyPlace();
  return mine?.cityId && mine.city ? { id: mine.cityId, name: mine.city, from: "profile" } : null;
});

async function spotOf(id: string): Promise<{ lat: number; lng: number } | null> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife(LIFE);
  const { data, error } = await publicClient().from("entities").select("lat,lng").eq("id", Number(id)).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.lat != null && data.lng != null ? { lat: data.lat as number, lng: data.lng as number } : null;
}
/** The middle of that city, for what is close by when the phone doesn't say where it is. */
export async function getNearSpot(): Promise<{ name: string; lat: number; lng: number } | null> {
  const city = await getNearCity();
  const spot = city && await spotOf(city.id);
  return spot && { name: city.name, ...spot };
}

/** Which of our lists have something in a city, most first. */
export async function listsInCity(cityId: string): Promise<{ list_id: number; members: number }[]> {
  "use cache: remote";
  cacheTag(CATALOGUE);
  cacheLife({ stale: 60, revalidate: 600, expire: 86400 });
  const { data, error } = await publicClient().rpc("lists_in_city", { p_city: Number(cityId) });
  if (error) throw new Error(error.message);
  return (data ?? []) as { list_id: number; members: number }[];
}

/** For the first minutes: the city you are in and its own lists, such as "Top museums in Amsterdam". Null when no city is known. */
export async function getCityLists(): Promise<{ city: NearCity; lists: { id: string; name: string; slug: string; total: number }[] } | null> {
  const city = await getNearCity();
  if (!city) return null;
  const base = await shared(sharedExplore, async () => readExplore(await createClient())).catch(() => null);
  return {
    city,
    lists: (base?.lists ?? []).filter((x) => String(x.rec.city_id) === city.id && x.total > 0)
      .map((x) => ({ id: String(x.rec.id), name: x.rec.name, slug: x.rec.slug, total: x.total })),
  };
}
