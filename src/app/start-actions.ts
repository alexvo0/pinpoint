"use server";

import { refresh } from "next/cache";
import { branchName } from "@/lib/data";
import { shared, sharedListBase, sharedRpc } from "@/lib/shared";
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
      rows: page.rows.map((r) => ({ id: String(r.id), name: branchName(r.type, r.name, r.street), place: r.place ?? null, country: r.country, year: r.year })),
    };
  } catch { return null; }
}

const ids = (v: unknown, most: number): v is string[] => Array.isArray(v) && v.length <= most && v.every((x) => typeof x === "string" && /^\d{1,18}$/.test(x));
const some = <T,>(all: T[], n: number) => Array.from({ length: Math.ceil(all.length / n) }, (_, i) => all.slice(i * n, (i + 1) * n));

/** Keeps what somebody chose and ticked in the first minutes. Can run again: what is there already stays as it is. */
export async function finishStart(input: { themes: number[]; lists: string[]; /** Only these types of a list, by list id. */ types?: Record<string, string[]>; things: string[] }): Promise<{ ok: boolean; signIn?: boolean }> {
  const { themes, lists, types = {}, things } = input ?? {};
  if (!ids(lists, 200) || !ids(things, 5000) || !Array.isArray(themes) || themes.length > 50 || !themes.every((t) => Number.isInteger(t) && t > 0)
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
  for (const part of some([...new Set(things)], 200)) {
    const { data: have, error } = await supabase.from("logs").select("entity_id").eq("user_id", me).eq("status", "logged").in("entity_id", part.map(Number));
    if (error) return { ok: false };
    const known = new Set((have ?? []).map((r) => String(r.entity_id)));
    const fresh = part.filter((id) => !known.has(id)).map((id) => ({ user_id: me, entity_id: Number(id), status: "logged", visibility: "friends" }));
    if (fresh.length && (await supabase.from("logs").insert(fresh)).error) return { ok: false };
  }
  refresh();
  return { ok: true };
}

/** Somebody made an account to keep a list they came to see: they follow it, with what they ticked there. `code`: through its secret link. Can run again. */
export async function saveOpen(input: { list: string; code: string | null; things: string[] }): Promise<{ ok: boolean; signIn?: boolean }> {
  const { list, code, things } = input ?? {};
  if (!ids([list], 1) || !ids(things, 500) || (code !== null && !/^[0-9a-f]{32}$/.test(String(code)))) return { ok: false };
  if (code !== null && (await (await createClient()).rpc("join_shared", { p_code: code })).error) return { ok: false };
  const r = await finishStart({ themes: [], lists: [list], things });
  // Somebody new skips /start this way, so Home shows two small steps instead.
  if (r.ok) await (await createClient()).rpc("my_first_steps", { p_do: "start" });
  return r;
}
