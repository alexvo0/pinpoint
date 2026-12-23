"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { NEAR_COOKIE, type Audience, type City } from "@/lib/nearby";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: boolean };
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

/** Turns the phone's location into a city and remembers only that city, for six hours. The location itself is not kept. */
export async function locate(lat: number, lng: number): Promise<{ ok: boolean; city: string | null }> {
  if (![lat, lng].every((v) => typeof v === "number" && Number.isFinite(v)) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { ok: false, city: null };
  try {
    // Not through the shared cache, which would keep the spot.
    const { data, error } = await (await createClient()).rpc("city_near", { p_lat: Math.round(lat * 100) / 100, p_lng: Math.round(lng * 100) / 100 });
    if (error) return { ok: false, city: null };
    const city = data as City | null;
    if (city) {
      (await cookies()).set(NEAR_COOKIE, city.id, { maxAge: 6 * 3600, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
      refresh();
    }
    return { ok: true, city: city?.name ?? null };
  } catch { return { ok: false, city: null }; }
}

/** Where you live: a city, only a country, or nothing. Without an audience that choice stays as it was, friends at first. */
export async function setMyPlace(placeId: string | null, audience?: Audience): Promise<Result> {
  if (placeId !== null && !idOk(placeId)) return { ok: false };
  if (audience !== undefined && !["private", "friends", "public"].includes(audience)) return { ok: false };
  const { error } = await (await createClient()).rpc("my_set_place", { p_place: placeId === null ? null : Number(placeId), p_audience: audience ?? null });
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

/** "Do you live in Amsterdam?" No. */
export async function notHere(cityId: string): Promise<Result> {
  if (!idOk(cityId)) return { ok: false };
  const { error } = await (await createClient()).rpc("my_not_here", { p_city: Number(cityId) });
  if (error) return { ok: false };
  refresh();
  return { ok: true };
}

/** Cities and countries by name, for the choice in Settings. */
export async function findPlaces(q: string): Promise<(City & { code: string | null; country: boolean })[]> {
  const term = String(q ?? "").trim().slice(0, 60);
  if (term.length < 2) return [];
  const supabase = await createClient();
  const [countries, cities] = await Promise.all(["country", "city"].map((c) => supabase.rpc("search_things", { p_q: term, p_category: c, p_limit: 8 })));
  type Hit = { id: string; name: string; type: string; country: string | null };
  const hits = (r: { data: unknown }, country: boolean) => ((r.data ?? []) as Hit[]).map((h) => ({ id: h.id, name: h.name, code: h.country, country }));
  return [...hits(countries, true).slice(0, 3), ...hits(cities, false)];
}
