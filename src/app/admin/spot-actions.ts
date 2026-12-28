"use server";

import { countryAt } from "@/lib/where";

/** The country a spot is in, from our own map. Null at sea. */
export async function spotCountry(lat: number, lng: number): Promise<string | null> {
  return Number.isFinite(lat) && Number.isFinite(lng) ? countryAt(lat, lng) : null;
}
