"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { FILTER_LABEL, getNearRows, getRowsToAdd, type AddAnswer, type ListRow, type NearAsk } from "@/lib/data";
import { FACT } from "@/lib/list-parts";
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

/** The rows of a list from the spot of the phone, nearest first. The spot is rounded, used for this answer and kept nowhere. */
export async function nearRows(ask: NearAsk, at: { lat: number; lng: number }): Promise<ListRow[] | null> {
  const a = ask, whole = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
  if (!a || !idOk(a.listId) || (a.part !== null && !idOk(a.part)) || !Object.hasOwn(FILTER_LABEL, a.filter) || typeof a.q !== "string"
    || (a.fact !== null && !FACT.test(String(a.fact))) || !whole(a.limit, 500) || !whole(a.from, 1_000_000)) return null;
  if (!at || ![at.lat, at.lng].every((v) => typeof v === "number" && Number.isFinite(v)) || Math.abs(at.lat) > 90 || Math.abs(at.lng) > 180) return null;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return getNearRows({ ...a, q: a.q.slice(0, 80), long: a.long === true }, { lat: round(at.lat), lng: round(at.lng) }).catch(() => null);
}

/** What somebody can add to a list that shows only their own. */
export async function rowsToAdd(listId: string, q: string, fact: string | null): Promise<AddAnswer | null> {
  if (!idOk(listId) || typeof q !== "string" || (fact !== null && !FACT.test(String(fact)))) return null;
  return getRowsToAdd(listId, q.trim().slice(0, 80), fact).catch(() => null);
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

/** Words a search found nothing for. The back-end shows them once two people typed the same; never who (note_missed()). */
export async function noteMissed(words: string): Promise<void> {
  if (typeof words !== "string") return;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims?.sub) await supabase.rpc("note_missed", { p_words: words.slice(0, 80) });
}
