"use server";

import { refresh } from "next/cache";
import { getUser } from "@/lib/data";
import { plain } from "@/lib/list-words";
import { cleanLog, type LogInput } from "@/lib/log-input";
import { rowsNamed, rowsNear } from "@/lib/known-names";
import { NAME_KINDS, type NameRow } from "@/lib/name-files";
import { MAX_NAMES, type OwnResult, type Place } from "@/lib/own-lists";
import { kindOfNames, plainTopic, type OurList } from "@/lib/import-goes";
import { sortNames } from "@/lib/sort-names";
import { sharedExplore } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import { isWay, type Way } from "@/lib/ways";
import { placeFields } from "@/lib/where";

const ERR = "That did not work. Try again.";
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v), keyOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
async function call<T>(fn: string, args: Record<string, unknown>): Promise<OwnResult<T>> {
  const { data, error } = await (await createClient()).rpc(fn, args);
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : error.code === "42501" ? "Sign in again." : ERR };
  return { ok: true, data: data as T };
}

/** Our lists of these kinds, with how many of these things are on each. Null: all our catalogues. */
export async function importLists(ids: string[], types: string[] | null): Promise<OwnResult<OurList[]>> {
  return Array.isArray(ids) && ids.every(idOk) && (types === null || Array.isArray(types)) ? call("my_import_lists", { p_ids: ids.slice(0, 5000).map(Number), p_types: types && types.slice(0, 10).map(String) }) : { ok: false, error: ERR };
}
/** Films, books and artists we only know by name, called exactly this. Null when the files can't be read. */
export async function namesInFiles(names: string[], kinds: string[]): Promise<Record<string, NameRow[]> | null> {
  if (!Array.isArray(names) || !Array.isArray(kinds) || !(await getUser())) return {};
  return rowsNamed(names.slice(0, MAX_NAMES).map((n) => String(n).slice(0, 200)), kinds.filter((k) => (NAME_KINDS as readonly string[]).includes(k))).catch((e) => { console.error(e); return null; });
}
/** The same for names that are written a little differently there. */
export async function namesCloseInFiles(names: string[], kinds: string[]): Promise<Record<string, NameRow[]>> {
  if (!Array.isArray(names) || !Array.isArray(kinds) || !(await getUser())) return {};
  return rowsNear(names.slice(0, 100).map((n) => String(n).slice(0, 200)), kinds.filter((k) => (NAME_KINDS as readonly string[]).includes(k))).catch((e) => { console.error(e); return {}; });
}
/** For a list of their own: which names of a pasted list are a film, book or artist that we only knew by name. Those become a thing of ours, so a tick there counts on our list as well. What could be several stays their words. */
export async function takeKnown(names: string[], sort: string[] | null, years: Record<string, number> = {}): Promise<Record<string, { id: string; name: string; type: string }>> {
  if (!Array.isArray(names) || !(sort === null || Array.isArray(sort)) || !(await getUser())) return {};
  const all = names.slice(0, MAX_NAMES).map((n) => String(n).slice(0, 200)), known = (k: string) => (NAME_KINDS as readonly string[]).includes(k);
  try {
    const kinds = (sort ?? kindOfNames(all.slice(0, 40), await rowsNamed(all.slice(0, 40), [...NAME_KINDS])) ?? []).map(String).filter(known);
    if (!kinds.length) return {};
    const rows = all.map((name) => ({ name, exact: null, like: null })), { sure } = await sortNames(kinds, { rows, country: null }, new Map(Object.entries(years ?? {}).map(([n, y]) => [n, Number(y)])), rowsNamed, rowsNear);
    const found = [...sure].flatMap(([name, o]) => (o.row ? [{ name, row: o.row }] : [])), out: Record<string, { id: string; name: string; type: string }> = {};
    for (let i = 0; i < found.length; i += 100) {
      const part = found.slice(i, i + 100), got = await call<(string | null)[]>("my_take_names", { p_rows: part.map((f) => f.row) });
      if (got.ok) got.data.forEach((id, n) => { const { name, row } = part[n]; if (id) out[name] = { id, name: row[1], type: NAME_KINDS[row[4] - 1] }; });
    }
    return out;
  } catch (e) { console.error(e); return {}; }
}
export type OwnOne = { id: string; name: string; slug: string; icon: string | null; hue: string | null; things: number; /** Others can see it. */ open: boolean };
/** The lists somebody made, the last one first. */
export async function listsYouMade(): Promise<OwnOne[]> {
  const user = await getUser();
  if (!user) return [];
  const { data } = await (await createClient()).from("lists").select("id,name,slug,icon,hue,visibility,for_friends,list_sizes(members)").eq("owner_id", user.id).is("left_at", null).order("created_at", { ascending: false }).limit(50);
  type Row = Omit<OwnOne, "things" | "open"> & { visibility: string; for_friends: boolean; list_sizes: { members: number } | { members: number }[] | null };
  return ((data ?? []) as unknown as Row[]).map(({ list_sizes: s, visibility, for_friends, ...l }) => ({ ...l, id: String(l.id), open: visibility !== "private" || for_friends, things: (Array.isArray(s) ? s[0]?.members : s?.members) ?? 0 }));
}

/** row: out of our name files, with its mark, so the database knows that it is ours. logs empty: for later. */
export type ImportItem = { id?: string; row?: NameRow; name: string; type?: string; place?: Place; note?: string; logs: LogInput[] };
/** One part of a file, at most 500 lines, into a list of ours. `last`: the pages of this person show it from then on. */
export async function importTo(key: string, list: string, items: ImportItem[], way: Way | null, also: string[], last: boolean): Promise<OwnResult<{ n: number; new: number }>> {
  if (!keyOk(key) || !idOk(list) || !Array.isArray(items) || !items.length || items.length > MAX_NAMES || (way !== null && !isWay(way)) || !Array.isArray(also) || !also.every(idOk)) return { ok: false, error: ERR };
  const rows = items.flatMap((x, i) => (Array.isArray(x.row) ? [[i, x.row] as const] : [])), ids = new Map<number, string>();
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100), got = await call<(string | null)[]>("my_take_names", { p_rows: part.map(([, r]) => r) });
    if (!got.ok) return got;
    got.data.forEach((id, n) => { if (id) ids.set(part[n][0], id); });
  }
  const r = await call<{ n: number; new: number }>("my_import", {
    p_key: key, p_list: Number(list), p_way: way, p_also: also.map(Number),
    p_items: items.map((x, i) => {
      const id = ids.get(i) ?? (idOk(x.id) ? x.id : null);
      return { ...(id ? { id } : { name: String(x.name).slice(0, 200), ...(x.type && { type: String(x.type) }), ...(x.place && placeFields(x.place)) }),
        ...(x.note && { note: String(x.note).slice(0, 2000) }), logs: (Array.isArray(x.logs) ? x.logs : []).slice(0, 50).map(cleanLog) };
    }),
  });
  if (last || !r.ok) refresh();
  return r;
}
/** Takes a whole import back. */
export async function undoImport(key: string): Promise<OwnResult<null>> {
  if (!keyOk(key)) return { ok: false, error: ERR };
  const r = await call<null>("my_undo_import", { p_key: key });
  if (r.ok) refresh();
  return r;
}

/** "Musicals I've seen": our catalogue of that, so no list of your own is needed. Null when the name says more. */
export async function catalogueNamed(name: string): Promise<OurList | null> {
  const topic = typeof name === "string" ? plainTopic(name.slice(0, 120)) : null;
  if (!topic) return null;
  const { lists } = await sharedExplore(), word = plain(topic);
  const hit = lists.find((l) => l.catalogue && plain(l.rec.name) === word), type = hit?.rec.catalogues?.entity_types?.key;
  if (!hit || !type) return null;
  const r = await importLists([], [type]);
  return r.ok ? r.data.find((l) => l.id === String(hit.rec.id) && l.takes) ?? null : null;
}
