"use server";

import { festivalSort } from "@/lib/answers";
import { ALL_DISTANCES } from "@/lib/runs";
import { refresh } from "next/cache";
import { findPlaces } from "@/app/place-actions";
import { getUser } from "@/lib/data";
import { animalOf, asMissing, closeTo, kindOf, listOf, askWithin, sourceHas } from "@/lib/missing";
import { askMap, branchTitle, chainOf, type Close, type How, type Missing } from "@/lib/missing-words";
import type { OwnResult, Place } from "@/lib/own-lists";
import { readNominatim } from "@/lib/places";
import { APP_NAME, SITE_URL } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { countryAt, placeFields } from "@/lib/where";

const FAILED = { ok: false as const, error: "That didn\u2019t work. Check your connection and try again." };
const spot = (lat: unknown, lng: unknown) => typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const isId = (x: unknown): x is string => typeof x === "string" && /^\d{1,18}$/.test(x);

/** A missing place on the open map, one search per tap. A chain goes before the words by itself. While somebody types: `/places/live`. */
export async function findMissing(list: string, q: string): Promise<OwnResult<Missing[]>> {
  if (!isId(list) || typeof q !== "string") return FAILED;
  const kind = await kindOf(list);
  if (!kind) return FAILED;
  const got = await findPlaces(askMap(kind, q.slice(0, 80)));
  return got.ok ? { ok: true, data: await asMissing(list, kind, got.data ?? []) } : got;
}

/** What the list has around a spot already. */
export async function closeBy(list: string, lat: number, lng: number): Promise<Close[]> {
  return isId(list) && spot(lat, lng) && (await getUser()) ? closeTo(list, lat, lng, askWithin((await kindOf(list)) ?? "")) : [];
}

/** The street and city of a spot somebody chose for a new place. Only that spot goes out, never who asks. The country is from our own map. */
export async function addressAt(lat: number, lng: number): Promise<{ street: string | null; city: string | null; country: string | null; land: string | null } | null> {
  if (!spot(lat, lng) || !(await getUser())) return null;
  const code = countryAt(lat, lng), base = process.env.PLACES_URL ?? "https://nominatim.openstreetmap.org";
  const land = code ? new Intl.DisplayNames("en", { type: "region" }).of(code) ?? null : null;
  if (base === "off") return { street: null, city: null, country: code, land };
  try {
    const res = await fetch(`${base}/reverse?${new URLSearchParams({ lat: lat.toFixed(5), lon: lng.toFixed(5), format: "jsonv2", addressdetails: "1", zoom: "18", "accept-language": "en" })}`,
      { headers: { "User-Agent": `${APP_NAME} (${SITE_URL})` }, signal: AbortSignal.timeout(4000), next: { revalidate: 86_400 } });
    const at = res.ok ? readNominatim([await res.json()])[0]?.place : null;
    return { street: at?.address ?? null, city: at?.city ?? null, country: at?.country ?? code, land };
  } catch { return { street: null, city: null, country: code, land }; }
}

/** What they said about it. The thing is there already, so without an answer it only stays empty. */
async function fillIn(id: unknown, details: Record<string, string> | null) {
  const filled = Object.entries(details ?? {}).filter(([k, v]) => typeof v === "string" && v.trim() && k.length < 60).slice(0, 6);
  if (filled.length) await (await createClient()).rpc("my_thing_details", { p_id: Number(id), p_details: Object.fromEntries(filled) });
}

/** A bird, a car or a musical is nowhere in particular: only its name, or a species out of our own file. */
async function addByName(key: string, list: string, name: string | null, qid: string | null, details: Record<string, string> | null): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const known = typeof qid === "string" ? await animalOf(qid) : null, title = known?.name ?? (typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 200) : "");
  if (!title || (qid && !known)) return FAILED;
  const { data, error } = await (await createClient()).rpc("my_add_missing", { p_key: key, p_list: Number(list), p_item: { name: title, ...(known && { qid: known.qid, latin: known.latin, groups: known.groups }) }, p_how: known ? "source" : "name", p_ours: !!known });
  if (error || !data) return error?.code === "P0001" ? { ok: false, error: `${error.message}.` } : FAILED;
  await fillIn(data, details);
  refresh();
  return { ok: true, id: String(data), name: title };
}

/** One detail of what they just added, saved by itself. Empty takes it off again. */
export async function sayDetail(id: string, key: string, value: string): Promise<boolean> {
  if (!isId(id) || typeof key !== "string" || typeof value !== "string") return false;
  const { error } = await (await createClient()).rpc("my_thing_details", { p_id: Number(id), p_details: { [key.slice(0, 60)]: value.trim().slice(0, 100) } });
  return !error;
}

/** Puts a missing place on the list. For who adds it at once, for everybody once it is approved in the back-end. The tick comes after it. */
export async function addMissing(key: string, list: string, how: How, at: Place | null, name: string | null, /** Of a run. */ distance: string | null = null, /** Of an animal in our own file. */ qid: string | null = null, /** Of a new thing, by the key of the detail. */ details: Record<string, string> | null = null): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(key)) || !isId(list) || !["source", "map", "name", "here", "pin", "address"].includes(how)) return FAILED;
  const of = await listOf(list), kind = of?.kind, chain = chainOf(kind ?? null);
  if (!of || !kind) return FAILED;
  if (of.named) return addByName(key, list, name, qid, details);
  if (how === "name" || !at || !spot(at.lat, at.lng)) return FAILED;
  const place = placeFields(at);
  // Only by its name, never with a pin: other things are counted in a city. And it is in no other one.
  if (kind === "city") { if (how !== "map") return FAILED; delete place.city; delete place.address; }
  const title = chain ? place.address && branchTitle(chain.name, place.city, place.address) : name?.trim();
  if (!title) return { ok: false, error: chain ? "Say which street it is on." : "Give it a name." };
  const ours = how === "source" || (await sourceHas(kind, place).catch(() => false));
  const { data, error } = await (await createClient()).rpc("my_add_missing", { p_key: key, p_list: Number(list), p_item: { ...place, kind: undefined, name: title.slice(0, 200), ...(ALL_DISTANCES.some((d) => d === distance) && { distance }) }, p_how: how, p_ours: ours });
  // P0001 is a message written for people.
  if (error || !data) return error?.code === "P0001" ? { ok: false, error: `${error.message}.` } : FAILED;
  // On a list of one sort nobody is asked for it.
  const sort = kind === "festival" ? festivalSort(of.slug) : null;
  await fillIn(data, sort ? { ...details, festival_type: sort } : details);
  refresh();
  return { ok: true, id: String(data), name: chain ? place.address! : title };
}
