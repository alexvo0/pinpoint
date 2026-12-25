"use server";

import { branchName, formFields, getEntity } from "@/lib/data";
import { closedText } from "@/lib/closed";
import { readChoices, type Choice } from "@/lib/choices";
import { category, type ListLook } from "@/lib/categories";
import { getNearSpot } from "@/lib/nearby";
import type { Place } from "@/lib/own-lists";
import { readFields, sharedFields } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import type { Way } from "@/lib/ways";
import { countryAt } from "@/lib/where";

export type LogThing = {
  id: string; name: string; slug: string; type: string; country: string | null; closed: string | null; repeatable: boolean;
  /** From the spot of the phone; without that a distance would say nothing. */ metres: number | null;
  /** Ticked through another log, or logged itself. */ done: boolean; logged: boolean;
  /** On lists where you track that: spotted, or driven on a track. */ way: Way | null;
  /** For something on none of your lists: a list it is on. */ list: { name: string; slug: string } | null;
};
export type LogThings = {
  mine: LogThing[]; others: LogThing[]; lists: { id: string; name: string; slug: string; type: string | null; look: ListLook; total: number }[];
  /** Nothing has the words typed: this only comes close. */ close: boolean;
  /** What "nearby" goes by: the phone, or a city. Null when nothing tells. */ near: "phone" | string | null;
};

/**
 * What the pop-up behind the plus shows. Without words: things close by, on your lists first. The spot of the phone comes
 * rounded and is used for this answer only; without it the city you seem to be in will do.
 */
export async function logThings(q: string, at: { lat: number; lng: number } | null): Promise<LogThings | null> {
  if (typeof q !== "string") return null;
  const phone = at && [at.lat, at.lng].every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 ? at : null;
  const city = phone ? null : await getNearSpot().catch(() => null);
  const spot = phone ?? city;
  const { data, error } = await (await createClient()).rpc("my_log_things", { p_q: q.trim().slice(0, 80) || null, p_lat: spot?.lat ?? null, p_lng: spot?.lng ?? null });
  if (error || !data) return null;
  type Row = Omit<LogThing, "closed"> & { street: string | null; closed: unknown; reopens: unknown };
  const d = data as { mine: Row[]; others: Row[]; lists: (Omit<LogThings["lists"][number], "look"> & ListLook)[]; close: boolean };
  const thing = ({ street, closed, reopens, ...r }: Row): LogThing =>
    ({ ...r, way: r.way ?? null, name: branchName(r.type, r.name, street), closed: closedText(closed, reopens), metres: phone ? r.metres : null });
  return {
    mine: d.mine.map(thing), others: d.others.map(thing), lists: d.lists.map(({ icon, hue, ...l }) => ({ ...l, look: { icon, hue } })),
    close: d.close, near: phone ? "phone" : city?.name ?? null,
  };
}

/** What the log form of one thing asks, with your latest log of it. */
export async function logForm(entityId: string) {
  if (!/^\d{1,18}$/.test(entityId)) return null;
  const e = await getEntity(entityId).catch(() => null);
  if (!e?.signedIn) return null;
  const latest = [...e.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  return {
    fields: e.fields, currency: e.currency,
    // Things you do once keep their one log; on the others the form is for a new visit.
    edit: e.repeatable ? null : latest,
  };
}
export type LogFormData = NonNullable<Awaited<ReturnType<typeof logForm>>>;

/** Answers for one detail that other things of the category have, for what somebody types. Null when it did not load. */
export async function findChoices(entityId: string, field: string, q: string): Promise<Choice[] | null> {
  if (!/^\d{1,18}$/.test(entityId) || typeof field !== "string" || typeof q !== "string") return null;
  const { data, error } = await (await createClient()).rpc("find_log_choices", { p_entity: Number(entityId), p_field: field, p_q: q.slice(0, 80) });
  return error ? null : readChoices(data);
}

/**
 * What the form beside a list you make or change asks: that of the thing, or of its category when it isn't there yet, plus
 * the details the list asks for (`details`), because the list may not be saved.
 */
export async function visitForm(entityId: string | null, type: string, details: string[]) {
  if (typeof type !== "string" || !Array.isArray(details) || (entityId !== null && !/^\d{1,18}$/.test(entityId))) return null;
  const supabase = await createClient();
  const [e, { data: t }] = await Promise.all([entityId ? getEntity(entityId).catch(() => null) : null, supabase.from("entity_types").select("id").eq("key", type).maybeSingle()]);
  if ((entityId && !e) || !t) return null;
  const base = await sharedFields(t.id as number).catch(() => readFields(supabase, t.id as number));
  const first = new Set(["venue", "rating"]);
  const own = formFields([...(e ? [] : base.type), ...details.map(String).map((k, i) => ({ field_key: k, placement: first.has(k) ? "first" : "button", position: k === "venue" ? 0 : 20 + i, label_override: null, options_override: null }))], base.defs);
  const fields = e ? [...e.fields, ...own.filter((f) => !e.fields.some((x) => x.key === f.key))].sort((a, b) => a.position - b.position) : own;
  return { fields, currency: e?.currency ?? "EUR", logs: e?.logs.filter((l) => l.status === "logged") ?? [] };
}
export type VisitForm = NonNullable<Awaited<ReturnType<typeof visitForm>>>;

/** Where it was: our own places, also by an old name, then theatres we only know by name. Null when it did not load. */
export async function findVenues(q: string): Promise<Choice[] | null> {
  if (typeof q !== "string") return null;
  type Hit = { id?: string; name: string; type?: string; city?: string; wikidata?: string; was?: string; closed?: string; reopens?: string };
  const { data, error } = await (await createClient()).rpc("search_venues", { p_q: q.slice(0, 80) });
  return error ? null : ((data ?? []) as Hit[]).map(({ closed, reopens, ...h }) => ({ ...h, ...(h.type && {
    line: [`${category(h.type).label}${h.city && h.type !== "city" ? ` in ${h.city}` : ""}`, h.was && `Was called ${h.was}`, closedText(closed, reopens)].filter(Boolean).join(" \u00b7 "),
  }) }));
}

/** Artists by name, with those somebody added themselves. Null when it did not load. */
export async function findArtists(q: string): Promise<Choice[] | null> {
  if (typeof q !== "string" || q.trim().length < 2) return [];
  const supabase = await createClient(), term = q.trim().slice(0, 80);
  type Hit = { id: string; name: string; type: string };
  const [ours, own] = await Promise.all([supabase.rpc("search_things", { p_q: term, p_category: "artist", p_limit: 8 }), supabase.rpc("my_match", { p_names: [term] })]);
  if (ours.error) return null;
  const mine = ((own.data ?? []) as { exact: Hit[] | null; like: Hit[] | null }[]).flatMap((m) => m.exact ?? m.like ?? []).filter((h) => h.type === "artist");
  const all = [...mine, ...((ours.data ?? []) as Hit[])];
  return all.filter((h, i) => all.findIndex((x) => x.id === h.id) === i).slice(0, 8).map((h) => ({ id: h.id, name: h.name }));
}

/** A place from the map as the answer of a log. We don't have it, so it ticks its city, or else its country. */
export async function venueOnMap(name: string, place: Place): Promise<Choice> {
  const venue: Choice = { name: String(name).trim().slice(0, 120), ...(typeof place?.city === "string" && place.city && { city: place.city.slice(0, 80) }) };
  const lat = Number(place?.lat), lng = Number(place?.lng), code = typeof place?.country === "string" ? place.country : countryAt(lat, lng);
  if (!code) return venue;
  const supabase = await createClient(), same = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  type Hit = { id: string; name: string; country: string | null };
  const [cities, land] = await Promise.all([
    venue.city ? supabase.rpc("search_things", { p_q: venue.city, p_category: "city", p_limit: 10 }) : { data: [] },
    supabase.from("entities").select("id").eq("source", "iso3166").eq("natural_key", code.toUpperCase()).maybeSingle(),
  ]);
  const city = ((cities.data ?? []) as Hit[]).find((c) => c.country === code.toUpperCase() && same(c.name) === same(venue.city!));
  const at = city?.id ?? land.data?.id;
  return at ? { ...venue, in: String(at) } : venue;
}
