"use server";

import { refresh } from "next/cache";
import { formFields, getEntity, getRowsToAdd, getUser, OWN_ASKS, type FieldDef } from "@/lib/data";
import { closedText } from "@/lib/closed";
import { readChoices, type Choice } from "@/lib/choices";
import { category, type ListLook } from "@/lib/categories";
import { followedName, type PartRef } from "@/lib/list-parts";
import { nameRow, namesNotOurs } from "@/lib/known-names";
import { spelled } from "@/lib/short-names";
import { setOf, type NameSet } from "@/lib/name-files";
import { getNearSpot, spotOf } from "@/lib/nearby";
import { firstTry, otherHouse } from "@/lib/address";
import { branchOut, chainIn, wordsFor } from "@/lib/missing-words";
import type { Place } from "@/lib/own-lists";
import { readFields, shared, sharedFields, type FieldBase } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import { isWay, type Way } from "@/lib/ways";
import { sportIn } from "@/lib/runs";
import { askTimes } from "@/lib/times";
import { askRun, askSaw } from "@/lib/venues";
import { countryAt, placeFields } from "@/lib/where";

export type LogThing = {
  id: string; name: string; slug: string; type: string; country: string | null; closed: string | null; repeatable: boolean;
  /** From the spot of the phone; without that a distance would say nothing. */ metres: number | null;
  /** Ticked through another log, or logged itself. */ done: boolean; logged: boolean;
  /** On lists where you track that: spotted, or driven on a track. */ way: Way | null;
  /** For something on none of your lists: a list it is on. */ list: { name: string; slug: string } | null;
  /** Added by themselves, and only theirs to see so far. */ own: boolean;
  /** What it is, when it came from the places we search in ("yoga studio"), and the city it is in. */ what: string | null; city: string | null;
  /** What happens at a venue, as keys of categories. */ uses?: string[] | null;
  /** What can be filled in right after a tick. The choices of one thing (its stands) are not in here. */ fields: FieldDef[];
};
/** One of your lists to start from. `part`: they follow only that part of it. */
export type LogList = { id: string; name: string; type: string | null; look: ListLook; way: Way | null; part: string | null; last: string | null };
export type LogThings = {
  /** What they stand at, by the spot of the phone. */ here: LogThing | null;
  /** The lists they follow, when nothing close by counts for them. */ own: LogList[];
  mine: LogThing[]; others: LogThing[]; lists: { id: string; name: string; slug: string; type: string | null; look: ListLook; total: number }[];
  /** Nothing has the words typed: this only comes close. */ close: boolean;
  /** What "nearby" goes by: the phone, or a city. Null when nothing tells. */ near: "phone" | string | null;
};

type Switches = Parameters<typeof formFields>[0];
type Db = Awaited<ReturnType<typeof createClient>>;
/** What a form of these categories asks; with `asks`, what the lists of one thing ask on top of that. */
async function fieldsOf(db: Db, kinds: number[]): Promise<(kind: number, asks?: Switches | null) => FieldDef[]> {
  const base = new Map(await Promise.all([...new Set(kinds)].map(async (k) => [k, await shared(() => sharedFields(k), () => readFields(db, k)).catch((): FieldBase => ({ type: [], defs: [] }))] as const)));
  const plain = new Map([...base].map(([k, b]) => [k, formFields(b.type, b.defs, {}, b.added)]));
  return (kind, asks) => {
    const b = base.get(kind);
    return asks?.length && b ? formFields([...b.type, ...asks], b.defs, {}, b.added) : plain.get(kind) ?? [];
  };
}
/** Kinds that can be on our lists of venues (the Royal Albert Hall was a landmark already), and events, where people take part or watch. */
const VENUES = new Set(["stadium", "wonder", "event"]);
async function usesOf(db: Db, ids: string[]): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map();
  const { data } = await db.rpc("venue_uses", { p_ids: ids.map(Number) });
  return new Map(((data ?? []) as { entity_id: number; uses: string[] }[]).map((r) => [String(r.entity_id), r.uses]));
}
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

/**
 * What the pop-up behind the plus shows. Without words: things close by, on your lists first. The spot of the phone comes
 * rounded and is used for this answer only; without it the city you seem to be in will do. `city`: one they chose instead.
 */
export async function logThings(q: string, at: { lat: number; lng: number } | null, city: { id: string; name: string } | null = null): Promise<LogThings | null> {
  if (typeof q !== "string") return null;
  const chosen = city && idOk(city.id) ? await spotOf(city.id).catch(() => null) : null;
  const phone = !city && at && [at.lat, at.lng].every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 ? at : null;
  const guess = phone || city ? null : await getNearSpot().catch(() => null);
  const spot = phone ?? chosen ?? guess, supabase = await createClient();
  const typed = q.trim().slice(0, 160), ask = (q: string) => supabase.rpc("my_log_things", { p_q: q || null, p_lat: spot?.lat ?? null, p_lng: spot?.lng ?? null });
  const first = await ask(spelled(typed)), { error } = first;
  let { data } = first;
  if (error || !data) return null;
  type Row = Omit<LogThing, "closed" | "fields"> & { street: string | null; closed: unknown; reopens: unknown; kind: number; asks: Switches | null; uses: string[] | null };
  type Got = { here: Row | null; mine: Row[]; others: Row[]; lists: (Omit<LogThings["lists"][number], "look"> & ListLook)[]; close: boolean };
  // Nothing with all these words: perhaps an address as a map gives it, which ours writes shorter.
  const names = (x: Got) => [...x.mine, ...x.others];
  if (typed && ((data as Got).close || !names(data as Got).length)) data = (await firstTry(typed, async (x) => {
    const got = (await ask(x)).data as Got | null, right = (r: Row) => !otherHouse(x, r.name);
    return got && !got.close && names(got).some(right) ? { ...got, mine: got.mine.filter(right), others: got.others.filter(right) } : null;
  }))?.got ?? data;
  const d = data as Got;
  // In the middle of a city nobody stands anywhere: that spot is only a guess.
  const here = phone ? d.here : null;
  const [fields, own] = await Promise.all([
    fieldsOf(supabase, [...d.mine, ...d.others, ...(here ? [here] : [])].map((r) => r.kind)),
    q.trim().length < 2 && !d.mine.length && !here ? supabase.rpc("my_log_lists") : null,
  ]);
  const thing = ({ street, closed, reopens, kind, asks, ...r }: Row): LogThing =>
    ({ ...r, own: !!r.own, way: r.way ?? null, name: branchOut(r.type, r.name, street), closed: closedText(closed, reopens), metres: phone ? r.metres : null, fields: askTimes(askRun(askSaw(fields(kind, r.own ? [...(asks ?? []), ...OWN_ASKS] : asks), r.uses)), r.type, { driven: r.way === "driven" }) });
  type Own = Omit<LogList, "look" | "part"> & ListLook & { parts: Pick<PartRef, "id" | "name" | "own" | "fact">[] | null };
  return {
    here: here && thing(here), mine: d.mine.map(thing), others: d.others.map(thing), lists: d.lists.map(({ icon, hue, ...l }) => ({ ...l, look: { icon, hue } })),
    own: ((own?.data ?? []) as Own[]).map(({ icon, hue, parts, ...l }) => ({ ...l, name: followedName(l.name, parts), look: { icon, hue }, part: parts?.length === 1 ? parts[0].id : null })),
    close: d.close, near: phone ? "phone" : city && chosen ? city.name : guess?.name ?? null,
  };
}

/** The same rows for one of your lists: what is still open on it, or what has these words. */
export async function logInList(list: Pick<LogList, "id" | "name" | "part" | "way" | "type">, q: string): Promise<LogThing[] | null> {
  if (!list || !idOk(list.id) || (list.part !== null && !idOk(list.part)) || (list.way !== null && !isWay(list.way)) || typeof q !== "string") return null;
  const supabase = await createClient();
  const [got, { data: types }, { data: asks }] = await Promise.all([
    getRowsToAdd(list.id, wordsFor(typeof list.type === "string" && typeof list.name === "string" ? chainIn(list.type, list.name) : null, q.slice(0, 160)), null, list.part).catch(() => null),
    supabase.from("entity_types").select("id,key,repeatable"),
    supabase.from("list_log_fields").select("field_key,placement,position,label_override,options_override").eq("list_id", Number(list.id)),
  ]);
  if (!got || !types) return null;
  const kind = new Map((types as { id: number; key: string; repeatable: boolean }[]).map((t) => [t.key, t]));
  const fields = await fieldsOf(supabase, got.rows.flatMap((r) => kind.get(r.categoryKey)?.id ?? []));
  const uses = await usesOf(supabase, got.rows.filter((r) => VENUES.has(r.categoryKey)).map((r) => r.entityId));
  return got.rows.map((r) => ({
    id: r.entityId, name: r.name, slug: r.slug, type: r.categoryKey, country: r.country, closed: r.closed ?? null, repeatable: !!kind.get(r.categoryKey)?.repeatable,
    own: false, what: null, city: null,
    metres: null, done: r.done, logged: r.logged, way: list.way, list: null, uses: uses.get(r.entityId), fields: askTimes(askRun(askSaw(fields(kind.get(r.categoryKey)?.id ?? 0, asks as Switches | null), uses.get(r.entityId))), r.categoryKey, { driven: list.way === "driven" }),
  }));
}

/**
 * Logs something we don't have: a place out of our files or from the map, or only a name. It becomes a thing only they see, on no
 * list yet. `log` is null when it was there already and logged before. `key`: sending it twice logs it once.
 */
export async function logOwn(key: string, name: string, place: Place | null, type: string | null = null): Promise<{ ok: true; thing: LogThing; log: string | null } | { ok: false; error: string }> {
  const FAILED = { ok: false as const, error: "That didn\u2019t work. Check your connection and try again." };
  if (typeof key !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key) || typeof name !== "string" || !name.trim()) return FAILED;
  const supabase = await createClient(), at = place && placeFields(place);
  const { data, error } = await supabase.rpc("my_log_own", { p_key: key, p_item: { name: name.trim().slice(0, 200), ...at, ...(typeof type === "string" && { type: type.slice(0, 40) }) } });
  // P0001 is a message written for people.
  if (error || !data) return error?.code === "P0001" ? { ok: false, error: `${error.message}.` } : FAILED;
  return (await justLogged(supabase, data as { entity: string; id?: string }, at?.country ?? null)) ?? FAILED;
}

/** What was logged just now, as a row of the pop-up. */
async function justLogged(supabase: Db, made: { entity: string; id?: string }, country: string | null): Promise<{ ok: true; thing: LogThing; log: string | null } | null> {
  const { data: row } = await supabase.from("entities").select("id,canonical_name,slug,status,attributes,entity_types(id,key,repeatable)").eq("id", Number(made.entity)).maybeSingle();
  if (!row) return null;
  refresh();
  const e = row as unknown as { id: number; canonical_name: string; slug: string; status: string; attributes: Record<string, unknown>; entity_types: { id: number; key: string; repeatable: boolean } };
  const uses = VENUES.has(e.entity_types.key) ? (await usesOf(supabase, [String(e.id)])).get(String(e.id)) : null;
  const text = (k: string) => (typeof e.attributes[k] === "string" ? e.attributes[k] as string : null), own = e.status !== "active";
  return { ok: true, log: made.id ?? null, thing: {
    id: String(e.id), name: e.canonical_name, slug: e.slug, type: e.entity_types.key, country, closed: closedText(e.attributes.closed, e.attributes.reopens), repeatable: e.entity_types.repeatable,
    own, what: text("kind"), city: text("city"), metres: null, done: !made.id, logged: !made.id, way: null, list: null,
    uses, fields: askTimes(askRun(askSaw((await fieldsOf(supabase, [e.entity_types.id]))(e.entity_types.id, own ? OWN_ASKS : null), uses), !!sportIn(e.attributes)), e.entity_types.key, { attributes: e.attributes }),
  } };
}

/** Logs an artist or title we only knew by name: it becomes a thing of ours, and that is ticked. `key`: sending it twice logs it once. */
export async function logKnown(key: string, type: string, qid: number, name: string): Promise<{ ok: true; thing: LogThing; log: string | null } | { ok: false; error: string }> {
  const FAILED = { ok: false as const, error: "That didn\u2019t work. Check your connection and try again." };
  if (typeof key !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key)) return FAILED;
  const entity = await (type === "artist" ? takeArtist(qid, name) : takeTitle(qid, name));
  if (!entity) return FAILED;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_send_log", { p_key: key, p_entity: Number(entity) });
  if (error || !data) return FAILED;
  return (await justLogged(supabase, { entity, id: (data as { id?: string }).id }, null)) ?? FAILED;
}

/** Who can be named as company with one tap: who they named before, the latest first, and then their friends. */
export async function logPeople(): Promise<string[]> {
  const supabase = await createClient();
  const [{ data: before }, { data: friends }] = await Promise.all([
    supabase.from("log_companions").select("companion_name").not("companion_name", "is", null).order("id", { ascending: false }).limit(60),
    supabase.rpc("my_friends"),
  ]);
  const named = ((before ?? []) as { companion_name: string }[]).map((r) => r.companion_name);
  const known = ((friends as { friends?: { name: string | null; username: string }[] } | null)?.friends ?? []).map((f) => f.name || f.username);
  const seen = new Set<string>();
  // A comma would split a name in two.
  return [...named, ...known].map((n) => n.replace(/,/g, " ").trim()).filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).slice(0, 12);
}

/** Cities to look around in from afar: the ones they ticked last. */
export async function logCities(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient(), { data: claims } = await supabase.auth.getClaims();
  const me = claims?.claims?.sub;
  if (!me) return [];
  // From their own newest logs to the cities among them: asked in one go, the database goes through every city we have.
  const { data: logs } = await supabase.from("logs").select("entity_id").eq("user_id", me).eq("status", "logged").order("created_at", { ascending: false }).limit(200);
  const ids = [...new Set((logs ?? []).map((l) => l.entity_id))];
  if (!ids.length) return [];
  const { data } = await supabase.from("entities").select("id,canonical_name,entity_types!inner(key)").in("id", ids).eq("entity_types.key", "city");
  return (data ?? []).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).slice(0, 5).map((c) => ({ id: String(c.id), name: c.canonical_name }));
}

/** What the log form of one thing asks, with your latest log of it. */
export async function logForm(entityId: string) {
  if (!idOk(entityId)) return null;
  const e = await getEntity(entityId).catch(() => null);
  if (!e?.signedIn) return null;
  const newest = [...e.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), latest = newest[0] ?? null;
  const visits = newest.filter((l) => l.status === "logged"), last = visits[0] ?? null;
  return {
    fields: e.fields, currency: e.currency, type: e.categoryKey,
    // Things you do once keep their one log; on the others the form is for a new visit.
    edit: e.repeatable ? null : latest,
    /** Behind the pencil on a list: the visit logged last, its photos, and how many visits there are. */
    last, photos: e.photos.filter((p) => p.logId === last?.id).length, visits: visits.length,
  };
}
export type LogFormData = NonNullable<Awaited<ReturnType<typeof logForm>>>;

/** Answers for one detail that other things of the category have, for what somebody types. Null when it did not load. */
export async function findChoices(entityId: string, field: string, q: string): Promise<Choice[] | null> {
  if (!/^\d{1,18}$/.test(entityId) || typeof field !== "string" || typeof q !== "string") return null;
  const { data, error } = await (await createClient()).rpc("find_log_choices", { p_entity: Number(entityId), p_field: field, p_q: q.slice(0, 80) });
  return error ? null : ((data ?? []) as { was?: string }[]).flatMap((h) => readChoices([h]).map((c) => (h.was ? { ...c, also: [h.was] } : c)));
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
  const own = formFields([...(e ? [] : base.type), ...details.map(String).map((k, i) => ({ field_key: k, placement: first.has(k) ? "first" : "button", position: k === "venue" ? 0 : 20 + i, label_override: null, options_override: null }))], base.defs, {}, base.added);
  const fields = e ? [...e.fields, ...own.filter((f) => !e.fields.some((x) => x.key === f.key))].sort((a, b) => a.position - b.position) : askTimes(askSaw(own, null), type);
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
  const things: Choice[] = all.filter((h, i) => all.findIndex((x) => x.id === h.id) === i).slice(0, 8).map((h) => ({ id: h.id, name: h.name }));
  // Room left: artists we only know by name. Their id starts with "q" until somebody picks one (takeArtist).
  const more = things.length < 8 ? await knownArtists(term) : [];
  return [...things, ...more.slice(0, 8 - things.length).map((a) => ({ id: `q${a.qid}`, name: a.name, ...(a.about && { line: a.about }) }))];
}

export type KnownArtist = { qid: number; name: string; about: string | null };
export type KnownTitle = { qid: number; name: string; type: string; /** "Christopher Nolan, 2010". */ about: string | null };
/** The names are for people with an account here; the first minutes ask them with a limit (startTitles()). */
const namesInFiles = async (q: string, set: NameSet, kind: string | null): Promise<KnownTitle[] | null> => ((await getUser()) ? namesNotOurs(q, set, kind) : []);
/** Artists by the start of their name, that are no thing of ours yet. None when that did not load. */
export async function knownArtists(q: string): Promise<KnownArtist[]> {
  if (typeof q !== "string" || q.trim().length < 3) return [];
  return (await namesInFiles(q.trim().slice(0, 80), "artists", null)) ?? [];
}
/** Films, books, series and video games by the start of their name, that are no thing of ours yet; `kind`: only of that category. */
export async function knownTitles(q: string, kind: string | null = null): Promise<KnownTitle[]> {
  if (typeof q !== "string" || q.trim().length < 3) return [];
  const only = typeof kind === "string" ? kind : null;
  // A category without such names.
  if (only && setOf(only) !== "titles") return [];
  return (await namesInFiles(spelled(q.trim()).slice(0, 120), "titles", only)) ?? [];
}
/** Names of this category that are no thing of ours yet. None for a category without such names. */
export async function knownNames(q: string, type: string): Promise<KnownTitle[]> {
  return type === "artist" ? (await knownArtists(q)).map((a) => ({ ...a, type })) : knownTitles(q, type);
}
/** The thing for one of them, made now if nobody picked it before. Its id, or null when that did not work. The name only says where to look: what the thing is called comes from our file. */
async function takeName(set: NameSet, qid: number, name: string): Promise<string | null> {
  if (!Number.isInteger(qid) || qid <= 0 || qid > 2_147_483_647) return null;
  const row = typeof name === "string" ? await nameRow(qid, name.slice(0, 200), set) : null;
  if (!row) return null;
  const { data, error } = await (await createClient()).rpc("my_take_name", { p_qid: qid, p_kind: row[4], p_name: row[1], p_by: row[2], p_year: row[3], p_mark: row[6] });
  return error ? null : String(data);
}
export async function takeArtist(qid: number, name: string): Promise<string | null> { return takeName("artists", qid, name); }
export async function takeTitle(qid: number, name: string): Promise<string | null> { return takeName("titles", qid, name); }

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
