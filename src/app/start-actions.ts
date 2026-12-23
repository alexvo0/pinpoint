"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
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
export async function finishStart(input: { themes: number[]; lists: string[]; things: string[] }): Promise<{ ok: boolean; signIn?: boolean }> {
  const { themes, lists, things } = input ?? {};
  if (!ids(lists, 200) || !ids(things, 5000) || !Array.isArray(themes) || themes.length > 50 || !themes.every((t) => Number.isInteger(t) && t > 0)) return { ok: false };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const me = data?.claims?.sub;
  if (typeof me !== "string") return { ok: false, signIn: true };

  const { data: last, error: e1 } = await supabase.from("list_follows").select("position").eq("user_id", me)
    .order("position", { ascending: false }).limit(1).maybeSingle();
  if (e1) return { ok: false };
  const first = (last?.position ?? -1) + 1;
  if (lists.length) {
    const { error } = await supabase.from("list_follows").upsert(
      [...new Set(lists)].map((id, i) => ({ user_id: me, list_id: Number(id), position: first + i })), { onConflict: "user_id,list_id", ignoreDuplicates: true });
    if (error) return { ok: false };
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
  // Only the profile reads the kept progress.
  if (things.length) after(async () => { await supabase.rpc("recompute_my_progress"); });
  refresh();
  return { ok: true };
}
