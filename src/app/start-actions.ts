"use server";

import { TOOK_PART, WATCHED } from "@/lib/venues";
import { refresh } from "next/cache";
import { branchName } from "@/lib/data";
import { matchNames } from "@/app/own-list-actions";
import { takeArtist, takeTitle } from "@/app/log-actions";
import { categoryNames } from "@/lib/categories";
import { namesNotOurs } from "@/lib/known-names";
import { spelled } from "@/lib/short-names";
import { mayAsk } from "@/lib/limit";
import { autoPick, candidates, fitOf, guessCategory, guessDetails, guessKind, guessLook, guessWord, KINDS, MAX_NAMES, sortOf, type StartList } from "@/lib/own-lists";
import { getCategoryOptions } from "@/lib/own-lists-data";
import { placeOf } from "@/lib/place-line";
import { readFirstTicks, shared, sharedFirstTicks, sharedListBase, sharedNames, sharedRpc } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

export type StartThing = { id: string; name: string; place: string | null; country: string | null; year: number | null };
export type StartThings = { total: number; /** The whole list, or only what the search found. */ whole: boolean; rows: StartThing[] };

/** Lists up to this long come whole; in a longer one you search. */
const WHOLE = 500, FOUND = 40;

/** The things of one of Pinpoint's lists, to tick before there is an account. */
export async function startThings(slug: string, q = ""): Promise<StartThings | null> {
  if (typeof slug !== "string" || typeof q !== "string") return null;
  try {
    const base = await sharedListBase(slug);
    if (!base) return null;
    const whole = base.total <= WHOLE, find = q.trim().slice(0, 80);
    if (!whole && find.length < 2) return { total: base.total, whole, rows: [] };
    const order = base.rec.default_order;
    const sort = !whole ? "az" : base.ranked && (!order || order === "rank") ? "rank" : base.years && (order === "newest" || order === "oldest") ? order : "az";
    const args = { p_list_id: base.rec.id, p_part: null, p_filter: "all", p_sort: sort, p_q: whole ? null : find, p_limit: whole ? WHOLE : FOUND, p_offset: 0 };
    const direct = async () => (await (await createClient()).rpc("my_list_page", args)).data as unknown;
    const page = (await (whole ? shared(() => sharedRpc("my_list_page", args), direct) : direct())) as
      { rows: { id: string; type: string; name: string; street?: string | null; place?: string | null; country: string | null; year: number | null }[] } | null;
    if (!page) return null;
    return {
      total: base.total, whole,
      rows: page.rows.map((r) => ({ id: String(r.id), name: branchName(r.type, r.name, r.street), place: placeOf(r.type, r.place, r.country), country: r.country, year: r.year })),
    };
  } catch { return null; }
}

export type StartPlace = { /** Null: what is closest around the city. */ name: string | null; city: boolean; rows: StartThing[] };
export type StartFirst = { /** Things on it have a spot, so a city says something. */ places: boolean; near: StartPlace | null; wider: StartPlace | null; known: StartThing[] };
/** What stands on a long list before somebody types: what is in the city they are in, and what is well known. The same for everybody there. */
export async function startFirst(slug: string, city: string | null): Promise<StartFirst | null> {
  if (typeof slug !== "string" || (city !== null && !/^\d{1,18}$/.test(String(city))) || !(await mayAsk("first", 120))) return null;
  try {
    const base = await sharedListBase(slug);
    if (!base) return null;
    const at = base.placed ? city : null;
    const got = await shared(() => sharedFirstTicks(base.rec.id, at), async () => readFirstTicks(await createClient(), base.rec.id, at));
    if (!got) return null;
    type Got = NonNullable<typeof got>;
    const things = (rows: Got["known"]) => rows.map((r) => ({ id: String(r.id), name: branchName(r.type, r.name, r.street), place: placeOf(r.type, r.place, r.country), country: r.country, year: r.year }));
    const place = (p: Got["near"]) => p && { name: p.name, city: p.kind === "city", rows: things(p.rows) };
    return { places: base.placed, near: place(got.near), wider: place(got.wider), known: things(got.known) };
  } catch (e) { console.error(e); return null; }
}

/** id: a thing of ours, or "q123" (a title) and "a123" (an artist) for what we only know by name. */
export type StartTitle = { name: string; type: string; about: string | null };
/** Every film, book, series and game we know that begins with these words, or every artist: also for who has no account yet. */
export async function startTitles(q: string, artists: boolean): Promise<(StartTitle & { id: string })[] | null> {
  const find = typeof q === "string" ? (artists === true ? q : spelled(q)).trim().replace(/\s+/g, " ").toLowerCase().slice(0, 60) : "";
  if (find.length < 3) return [];
  if (!(await mayAsk("titles", 60))) return null;
  try {
    const [ours, names] = await Promise.all([sharedNames(find, artists === true), namesNotOurs(find, artists === true ? "artists" : "titles", null, 12)]);
    // What is a thing of ours still shows when the files can't be read.
    return names || ours.length ? [...ours, ...(names ?? []).map(({ qid, ...t }) => ({ ...t, id: `${t.type === "artist" ? "a" : "q"}${qid}` }))] : null;
  } catch (e) { console.error(e); return null; }
}

const KNOWN = /^[qa]\d{1,10}$/;
/** What somebody ticked by name only becomes a thing of ours now. */
async function takeKnown(names: string[], called: Record<string, string>): Promise<string[] | null> {
  const got: string[] = [];
  for (const part of some(names, 5)) {
    const all = await Promise.all(part.map((n) => (n[0] === "a" ? takeArtist : takeTitle)(Number(n.slice(1)), called[n] ?? "")));
    if (all.some((id) => !id)) return null;
    got.push(...all.flatMap((id) => id ?? []));
  }
  return got;
}
/** Makes the list somebody started without an account. The ids of what is ticked on it, and its address. */
async function keepOwn(own: StartList): Promise<{ slug: string; ticked: string[] } | null> {
  const supabase = await createClient(), name = own.name.trim().replace(/\s+/g, " ").slice(0, 120) || "My list";
  const items = own.items.map((x) => ({ name: x.name.trim().slice(0, 200), on: x.on })).filter((x) => x.name).slice(0, MAX_NAMES);
  const [match, options] = await Promise.all([items.length ? matchNames(items.map((x) => x.name), name) : null, getCategoryOptions()]);
  // Without an answer every name stays the words they typed.
  const rows = match?.ok ? match.data.rows : [], fit = fitOf(rows, sortOf(name, null, categoryNames()), match?.ok ? match.data.country : null);
  const by = new Map(rows.map((r) => [r.name, r])), types: string[] = [];
  const picks = items.map((x) => {
    const m = by.get(x.name), id = m ? autoPick(m, fit) : "new", hit = m && id ? candidates(m, fit).find((f) => f.id === id) : undefined;
    if (hit) types.push(hit.type);
    return hit ? { id: hit.id } : { name: x.name, ...(id === null && { which: true }) };
  });
  const kind = KINDS.find((k) => k.key === guessKind(name)), things = types.length ? guessCategory(types, options) : "other";
  const category = options.find((o) => o.key === kind?.category)?.key ?? things, look = guessLook(name, category);
  // It ran before and stopped halfway: that one is still empty.
  const { data: half } = await supabase.from("lists").select("id,slug,list_sizes(members)").eq("name", name).eq("visibility", "private").gte("created_at", new Date(Date.now() - 3_600_000).toISOString()).limit(5);
  const again = ((half ?? []) as { id: number; slug: string; list_sizes: { members: number } | { members: number }[] | null }[]).find((l) => ![l.list_sizes].flat()[0]?.members);
  const made = again ?? (await supabase.rpc("my_new_list", { p_name: name, p_category: category, p_items: [], p_public: false, p_details: category === "other" ? guessDetails(name) : [],
    p_fields: { themes: category === "other" ? kind?.themes ?? null : null, icon: look.icon, hue: look.hue, tick_word: category === "other" ? guessWord(name) : null } })).data as { id: string | number; slug: string } | null;
  if (!made) return null;
  if (!picks.length) return { slug: made.slug, ticked: [] };
  const { data, error } = await supabase.rpc("my_list_put", { p_list: Number(made.id), p_items: picks });
  if (error) return null;
  const { ids } = data as { ids: string[] };
  // They keep the order somebody typed them in, without numbers.
  if (ids.length > 1 && !(await supabase.rpc("my_list_move", { p_list: Number(made.id), p_entity: Number(ids[0]), p_to: 1 })).error) await supabase.rpc("my_save_list", { p_id: Number(made.id), p_fields: { numbers: false } });
  return { slug: made.slug, ticked: ids.filter((_, i) => items[i].on) };
}

const ids = (v: unknown, most: number): v is string[] => Array.isArray(v) && v.length <= most && v.every((x) => typeof x === "string" && /^\d{1,18}$/.test(x));
const some = <T,>(all: T[], n: number) => Array.from({ length: Math.ceil(all.length / n) }, (_, i) => all.slice(i * n, (i + 1) * n));

/** What is on our runs too, but was ticked on a list about watching (the London Marathon on The Modern Season). */
async function watchedFrom(db: Awaited<ReturnType<typeof createClient>>, lists: string[], things: string[]): Promise<Set<string>> {
  if (!lists.length || !things.length) return new Set();
  const { data: about } = await db.rpc("venue_lists");
  const chosen = new Set(((about ?? []) as { list_id: number; category: string }[]).filter((l) => lists.includes(String(l.list_id))).map((l) => l.category));
  if (!chosen.has(WATCHED) || chosen.has(TOOK_PART)) return new Set();
  const { data: uses } = await db.rpc("venue_uses", { p_ids: things.map(Number) });
  return new Set(((uses ?? []) as { entity_id: number; uses: string[] }[]).filter((u) => u.uses.includes(WATCHED) && u.uses.includes(TOOK_PART)).map((u) => String(u.entity_id)));
}

/** Keeps what somebody chose and ticked in the first minutes. Can run again: what is there already stays as it is. */
export async function finishStart(input: { themes: number[]; lists: string[]; /** Only these types of a list, by list id. */ types?: Record<string, string[]>; things: string[]; /** What those we only know by name are called, by the id in `things`. */ names?: Record<string, string>; /** A list they made there. */ own?: StartList | null }): Promise<{ ok: boolean; signIn?: boolean; /** That list. */ slug?: string }> {
  const { themes, lists, types = {}, own = null } = input ?? {};
  const called = Object.fromEntries(Object.entries(input?.names ?? {}).slice(0, 200).filter(([, n]) => typeof n === "string"));
  const all = Array.isArray(input?.things) ? input.things : [], known = all.filter((x) => typeof x === "string" && KNOWN.test(x)).slice(0, 200), things = all.filter((x) => !known.includes(x));
  if (own !== null && (typeof own?.name !== "string" || !Array.isArray(own.items) || !own.items.every((x) => typeof x?.name === "string"))) return { ok: false };
  if (!ids(lists, 200) || known.length + things.length !== all.length || !ids(things, 5000) || !Array.isArray(themes) || themes.length > 50 || !themes.every((t) => Number.isInteger(t) && t > 0)
    || !types || typeof types !== "object" || Object.keys(types).length > 200 || !Object.values(types).every((t) => ids(t, 20))) return { ok: false };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const me = data?.claims?.sub;
  if (typeof me !== "string") return { ok: false, signIn: true };

  const { data: last, error: e1 } = await supabase.from("list_follows").select("position").eq("user_id", me)
    .order("position", { ascending: false }).limit(1).maybeSingle();
  if (e1) return { ok: false };
  const first = (last?.position ?? -1) + 1;
  if (lists.length) {
    const all = [...new Set(lists)].map((id, i) => ({ id, position: first + i })), some = all.filter((l) => types[l.id]?.length);
    const whole = all.filter((l) => !some.includes(l));
    const { error } = whole.length ? await supabase.from("list_follows").upsert(
      whole.map((l) => ({ user_id: me, list_id: Number(l.id), position: l.position })), { onConflict: "user_id,list_id", ignoreDuplicates: true }) : { error: null };
    if (error) return { ok: false };
    if (some.length) {
      const { data: have, error: e } = await supabase.from("list_follows").select("list_id").eq("user_id", me).in("list_id", some.map((l) => Number(l.id)));
      if (e) return { ok: false };
      const there = new Set((have ?? []).map((r) => String(r.list_id)));
      const done = await Promise.all(some.filter((l) => !there.has(l.id)).map((l) =>
        supabase.rpc("my_follow", { p_list: Number(l.id), p_whole: false, p_parts: types[l.id].map(Number), p_position: l.position })));
      if (done.some((r) => r.error)) return { ok: false };
    }
  }
  if (themes.length) {
    const { error } = await supabase.from("user_themes").upsert(
      [...new Set(themes)].map((id) => ({ user_id: me, theme_id: id, shown: true })), { onConflict: "user_id,theme_id", ignoreDuplicates: true });
    if (error) return { ok: false };
  }
  const taken = await takeKnown(known, called), mine = own && (await keepOwn(own));
  if (!taken || (own && !mine)) return { ok: false };
  for (const part of some([...new Set([...things, ...taken, ...(mine?.ticked ?? [])])], 200)) {
    const { data: have, error } = await supabase.from("logs").select("entity_id").eq("user_id", me).eq("status", "logged").in("entity_id", part.map(Number));
    if (error) return { ok: false };
    const known = new Set((have ?? []).map((r) => String(r.entity_id)));
    const logs = part.filter((id) => !known.has(id)), watched = await watchedFrom(supabase, lists, logs);
    const fresh = logs.map((id) => ({ user_id: me, entity_id: Number(id), status: "logged", visibility: "friends", fields: watched.has(id) ? { saw: [WATCHED] } : {} }));
    if (fresh.length && (await supabase.from("logs").insert(fresh)).error) return { ok: false };
  }
  refresh();
  return { ok: true, ...(mine && { slug: mine.slug }) };
}

/** Somebody made an account to keep a list they came to see: they follow it, with what they ticked there. `code`: through its secret link. `part`: they follow only that part. Can run again. */
export async function saveOpen(input: { list: string; code: string | null; things: string[]; part?: string | null }): Promise<{ ok: boolean; signIn?: boolean }> {
  const { list, code, things, part = null } = input ?? {};
  if (!ids([list], 1) || (part !== null && !ids([part], 1)) || !ids(things, 500) || (code !== null && !/^[0-9a-f]{32}$/.test(String(code)))) return { ok: false };
  if (code !== null && (await (await createClient()).rpc("join_shared", { p_code: code })).error) return { ok: false };
  const r = await finishStart({ themes: [], lists: [list], things, ...(part && { types: { [list]: [part] } }) });
  // Somebody new skips /start this way, so Home shows two small steps instead.
  if (r.ok) await (await createClient()).rpc("my_first_steps", { p_do: "start" });
  return r;
}
