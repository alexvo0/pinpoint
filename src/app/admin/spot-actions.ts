"use server";

import { isAdmin } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";
import { countryAt } from "@/lib/where";

const onEarth = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** The country a spot is in, from our own map. Null at sea. */
export async function spotCountry(lat: number, lng: number): Promise<string | null> {
  return onEarth(lat, lng) ? countryAt(lat, lng) : null;
}

export type CityCheck = { cities: { id: string; name: string; lat: number; lng: number }[]; near: { id: string; name: string } | null };
/** Where the cities are that a thing is in, and which city of ours a spot is near. */
export async function spotCities(lat: number, lng: number, cities: string[]): Promise<CityCheck | null> {
  if (!onEarth(lat, lng) || !cities.length || cities.length > 20 || !cities.every((c) => /^\d{1,18}$/.test(c)) || !(await isAdmin())) return null;
  const supabase = await createClient();
  const [{ data }, { data: near }] = await Promise.all([
    supabase.from("entities").select("id,canonical_name,lat,lng").in("id", cities.map(Number)),
    supabase.rpc("city_near", { p_lat: lat, p_lng: lng }),
  ]);
  const rows = (data ?? []) as { id: number; canonical_name: string; lat: number | null; lng: number | null }[];
  return {
    cities: rows.flatMap((c) => (c.lat === null || c.lng === null ? [] : [{ id: String(c.id), name: c.canonical_name, lat: c.lat, lng: c.lng }])),
    near: near as CityCheck["near"],
  };
}
