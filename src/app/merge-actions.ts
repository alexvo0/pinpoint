"use server";

import { randomUUID } from "node:crypto";
import { refresh, revalidateTag, updateTag } from "next/cache";
import { after } from "next/server";
import { importLists, listsYouMade, namesInFiles } from "@/app/import-actions";
import { matchNames } from "@/app/own-list-actions";
import { categoryNames } from "@/lib/categories";
import { sortNames } from "@/lib/sort-names";
import { kindsOf, mergesTo, rowsOf, type MergeItem, type MergeLook, type MergeTo, type Sorted } from "@/lib/merge-plan";
import { groupOf, type OurList } from "@/lib/import-goes";
import type { NameRow } from "@/lib/name-files";
import { MAX_NAMES, smallOf, type NameMatch, type OwnResult } from "@/lib/own-lists";
import { EXPLORE } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

const ERR = "That did not work. Try again.";
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v), keyOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
async function call<T>(fn: string, args: Record<string, unknown>): Promise<OwnResult<T>> {
  const { data, error } = await (await createClient()).rpc(fn, args);
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : error.code === "42501" ? "Sign in again." : ERR };
  return { ok: true, data: data as T };
}

/** Everything the screen needs to say what goes where: the old list, what its names are, and which things stand on which list. */
export type MergeReady = { look: MergeLook; to: MergeTo | null; sorted: Sorted; lists: OurList[]; on: Record<string, string[]> };
/** to: the list they picked, by its number. Left out: the one that fits best. */
export async function lookMerge(id: string, to?: string): Promise<OwnResult<MergeReady>> {
  if (!idOk(id) || (to !== undefined && !idOk(to)) || id === to) return { ok: false, error: ERR };
  const [got, mine, ours] = await Promise.all([call<MergeLook | null>("my_merge_look", { p_list: Number(id) }), to ? listsYouMade() : [], to ? importLists([], null) : null]);
  if (!got.ok) return got;
  const look = got.data, words = categoryNames(), none: Sorted = { sure: new Map(), near: [], fresh: [] };
  if (!look) return { ok: false, error: "This list is not there any more." };
  const ids = look.things.map((t) => t.id), own = mine.find((l) => l.id === to);
  if (own) {
    const on = await call<Record<string, string[]>>("my_on_lists", { p_lists: [Number(to)], p_ids: ids.map(Number) });
    return on.ok ? { ok: true, data: { look, to: { kind: "own", list: own }, sorted: none, lists: [], on: on.data } } : on;
  }
  // Only what they typed themselves is looked up: the rest is ours already.
  const typed = look.things.filter((t) => t.mine).map((t) => t.name), found: NameMatch[] = [];
  let country: string | null = null;
  for (let i = 0; i < typed.length; i += MAX_NAMES) {
    const r = await matchNames(typed.slice(i, i + MAX_NAMES), look.name, true);
    if (!r.ok) return r;
    found.push(...r.data.rows); country ??= r.data.country;
  }
  const rows = rowsOf(look.things, found), picked = to && ours?.ok ? ours.data.find((l) => l.id === to) : undefined, types = picked ? groupOf(picked.type) : kindsOf(look.name, rows, words);
  const sorted = types ? await sortNames(types, { rows: rows.filter((_, i) => look.things[i].mine), country }, new Map(), async (n, k) => (await namesInFiles(n, k)) ?? {}) : none;
  const all = [...new Set([...ids, ...[...sorted.sure.values(), ...sorted.near.flatMap((x) => x.options)].filter((o) => !o.row).map((o) => o.id)])];
  const kinds = [...new Set([...(types ?? []), ...look.things.filter((t) => t.type !== "other").map((t) => t.type)])];
  const lists = await importLists(all, kinds);
  if (!lists.ok) return lists;
  const goes = !types ? null : picked ? { list: lists.data.find((l) => l.id === to) ?? picked, also: lists.data.filter((l) => l.id !== to && l.takes && l.n > 0 && types.includes(l.type)) }
    : mergesTo(lists.data, types, rows.filter((r) => r.exact?.some((x) => types.includes(x.type)) || sorted.sure.has(r.name)).length);
  const use = [...new Map([...(goes ? [goes.list, ...goes.also] : []), ...lists.data.filter((l) => l.all && l.n > 0)].map((l) => [l.id, l])).values()].slice(0, 20);
  const on = await call<Record<string, string[]>>("my_on_lists", { p_lists: use.map((l) => Number(l.id)), p_ids: all.slice(0, 5000).map(Number) });
  return on.ok ? { ok: true, data: { look, to: goes && { kind: "ours", ...goes }, sorted, lists: use, on: on.data } } : on;
}

type Photo = { path: string; width: number; height: number; log?: string; list?: string; thing?: string };
/** The list they chose first. The same key on a second try does nothing twice. */
export async function mergeList(key: string, id: string, into: { list: string; items: MergeItem[] }[], keep: boolean): Promise<OwnResult<{ slug: string; name: string; gone: boolean }>> {
  const okItem = (x: MergeItem) => !!x && idOk(x.mine) && (x.id === undefined || idOk(x.id)) && (x.row === undefined || Array.isArray(x.row));
  if (!keyOk(key) || !idOk(id) || !Array.isArray(into) || !into.length || !into.every((g) => idOk(g?.list) && Array.isArray(g.items) && g.items.length <= 5000 && g.items.every(okItem))) return { ok: false, error: ERR };
  // Films, books and artists that only stand in our name files become a thing of ours first.
  const rows = into.flatMap((g) => g.items).flatMap((x) => (x.row ? [[x.mine, x.row] as [string, NameRow]] : [])), ids = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100), got = await call<(string | null)[]>("my_take_names", { p_rows: part.map(([, r]) => r) });
    if (!got.ok) return got;
    got.data.forEach((x, n) => { if (x) ids.set(part[n][0], x); });
  }
  const r = await call<{ slug: string; name: string; gone: boolean; photos: Photo[] }>("my_merge_list", { p_key: key, p_list: Number(id), p_keep: keep === true,
    p_into: into.map((g) => ({ list: Number(g.list), items: g.items.map((x) => ({ mine: x.mine, ...((ids.get(x.mine) ?? x.id) && { id: ids.get(x.mine) ?? x.id }) })) })) });
  if (!r.ok) return r;
  // Afterwards, because now would draw the page they are on again, which is that of a list that may be gone.
  after(() => revalidateTag(EXPLORE, { expire: 0 }));
  const { photos, ...said } = r.data, supabase = await createClient();
  // Files can't be moved by the database, and nobody waits for them.
  if (photos.length) after(() => copyPhotos(supabase, key, photos));
  return { ok: true, data: said };
}
/** Each photo of the old list gets a copy where it belongs now. One that fails stays where it was, and Undo needs nothing of this. */
async function copyPhotos(supabase: Awaited<ReturnType<typeof createClient>>, key: string, photos: Photo[]) {
  const { data } = await supabase.auth.getClaims(), me = data?.claims?.sub, from = supabase.storage.from("list-photos");
  if (typeof me !== "string") return;
  const one = async (p: Photo) => {
    const bucket = p.log ? "log-photos" : "list-photos", to = `${me}/${p.log ?? p.list}/${randomUUID()}.${p.path.split(".").at(-1)}`, made = p.log ? [to] : [to, smallOf(to)];
    const got = await Promise.all(made.map((path, i) => from.copy(i ? smallOf(p.path) : p.path, path, { destinationBucket: bucket })));
    const kept = got[0].error ? null : await supabase.rpc("my_merge_photo", { p_key: key, p_path: p.path, p_to: to });
    if (got[0].error || kept?.error) console.error("A photo of a merged list was not copied", got[0].error?.message ?? kept?.error?.message);
    if (!kept?.data) await supabase.storage.from(bucket).remove(made);
  };
  for (let i = 0; i < photos.length; i += 4) await Promise.all(photos.slice(i, i + 4).map(one));
}

/** all: right after it, everything as it was. Else only the old list comes back, up to thirty days later. */
export async function undoMerge(key: string, all: boolean): Promise<OwnResult<{ slug: string; name: string }>> {
  if (!keyOk(key)) return { ok: false, error: ERR };
  const r = await call<{ slug: string; name: string; files: { bucket: string; path: string }[] }>("my_undo_merge", { p_key: key, p_all: all === true });
  if (!r.ok) return r;
  const supabase = await createClient();
  for (const bucket of ["log-photos", "list-photos"]) {
    const paths = r.data.files.filter((f) => f.bucket === bucket).flatMap((f) => (bucket === "list-photos" ? [f.path, smallOf(f.path)] : [f.path]));
    if (paths.length) await supabase.storage.from(bucket).remove(paths);
  }
  updateTag(EXPLORE);
  refresh();
  return { ok: true, data: { slug: r.data.slug, name: r.data.name } };
}
/** The cross on "Merge with Musicals": never again for this list. */
export async function closeMergeLine(id: string): Promise<void> { if (idOk(id)) await call("my_merge_asked", { p_list: Number(id) }); }
export type MergedInto = { id: string; name: string; until: string };
/** What went into this list and can still come back, for its three dots. */
export async function mergedInto(id: string): Promise<MergedInto[]> {
  const r = idOk(id) ? await call<MergedInto[]>("my_merged_into", { p_list: Number(id) }) : null;
  return r?.ok ? r.data : [];
}
