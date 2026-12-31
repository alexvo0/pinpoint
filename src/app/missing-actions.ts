"use server";

import { ALL_DISTANCES } from "@/lib/runs";
import { refresh } from "next/cache";
import { findPlaces } from "@/app/place-actions";
import { branchName, getUser } from "@/lib/data";
import { animalOf, kindOf, listOf, askWithin, sameWithin, sourceHas } from "@/lib/missing";
import { askMap, branchTitle, chainOf, type Close, type How, type Missing } from "@/lib/missing-words";
import type { OwnResult, Place } from "@/lib/own-lists";
import { plainWords } from "@/lib/place-files";
import { readNominatim } from "@/lib/places";
import { APP_NAME, SITE_URL } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { countryAt, placeFields } from "@/lib/where";

const FAILED = { ok: false as const, error: "That didn\u2019t work. Check your connection and try again." };
const spot = (lat: unknown, lng: unknown) => typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const isId = (x: unknown): x is string => typeof x === "string" && /^\d{1,18}$/.test(x);

type Near = { id: number; name: string; type: string; attributes: Record<string, unknown>; metres: number };
async function closeTo(list: string, lat: number, lng: number, metres: number): Promise<Close[]> {
  const { data } = await (await createClient()).rpc("list_close_by", { p_list: Number(list), p_lat: lat, p_lng: lng, p_metres: metres });
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  return ((data ?? []) as Near[]).map((n) => ({ id: String(n.id), name: branchName(n.type, n.name, text(n.attributes.known) ?? text(n.attributes.address)), line: text(n.attributes.city), metres: n.metres }));
}

/** A missing place on the open map, one search per tap. A chain goes before the words by itself. */
export async function findMissing(list: string, q: string): Promise<OwnResult<Missing[]>> {
  if (!isId(list) || typeof q !== "string") return FAILED;
  const kind = await kindOf(list), chain = chainOf(kind);
  if (!kind) return FAILED;
  const got = await findPlaces(askMap(kind, q.slice(0, 80)));
  if (!got.ok) return got;
  // "McDonald's" and a street also finds the street itself, which is no McDonald's.
  const city = kind === "city", right = (got.data ?? []).filter((p) => (city ? p.town : !chain || p.name.search(chain.words) >= 0)).slice(0, 6);
  return { ok: true, data: await Promise.all(right.map(async (p): Promise<Missing> => {
    // The middle of a city is a few streets further on another map, so there the name says it.
    const near = await closeTo(list, p.place.lat, p.place.lng, city ? 8000 : sameWithin(kind)), have = city ? near.find((n) => plainWords(n.name) === plainWords(p.name) || n.metres < 1000) : near[0];
    return { key: `${p.name} ${p.place.lat} ${p.place.lng}`, name: chain ? p.place.address ?? p.line : p.name, line: chain ? p.place.city ?? p.line : p.line, place: p.place, how: "map", have: have ? { id: have.id, name: have.name } : null };
  })) };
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

/** A bird, a car or a musical is nowhere in particular: only its name, or a species out of our own file. */
async function addByName(key: string, list: string, name: string | null, qid: string | null): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const known = typeof qid === "string" ? await animalOf(qid) : null, title = known?.name ?? (typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 200) : "");
  if (!title || (qid && !known)) return FAILED;
  const { data, error } = await (await createClient()).rpc("my_add_missing", { p_key: key, p_list: Number(list), p_item: { name: title, ...(known && { qid: known.qid, latin: known.latin, groups: known.groups }) }, p_how: known ? "source" : "name", p_ours: !!known });
  if (error || !data) return error?.code === "P0001" ? { ok: false, error: `${error.message}.` } : FAILED;
  refresh();
  return { ok: true, id: String(data), name: title };
}

/** Puts a missing place on the list. For who adds it at once, for everybody once it is approved in the back-end. The tick comes after it. */
export async function addMissing(key: string, list: string, how: How, at: Place | null, name: string | null, /** Of a run. */ distance: string | null = null, /** Of an animal in our own file. */ qid: string | null = null): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(key)) || !isId(list) || !["source", "map", "name", "here", "pin", "address"].includes(how)) return FAILED;
  const of = await listOf(list), kind = of?.kind, chain = chainOf(kind ?? null);
  if (!of || !kind) return FAILED;
  if (of.named) return addByName(key, list, name, qid);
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
  refresh();
  return { ok: true, id: String(data), name: chain ? place.address! : title };
}
