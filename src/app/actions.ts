"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";

// After a change of your own, `refresh()` draws the page again and forgets the pages your browser kept. Not
// `revalidatePath`: that also empties the cache everybody shares (src/lib/shared.ts), so each tick would slow the app down.
async function requireUser(next: string) {
  const supabase = await createClient();
  // getClaims checks the token locally, so a tick costs no round trip to the Auth server.
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (typeof sub !== "string") redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user: { id: sub } };
}

const idOk = (v: string) => /^\d{1,18}$/.test(v);

export async function setFollow(listId: string, follow: boolean, from: string) {
  if (!idOk(listId)) return;
  const { supabase, user } = await requireUser(from);
  if (follow) {
    // After the last one: a count would give a place twice once you have unfollowed something.
    const { data: last } = await supabase.from("list_follows").select("position").eq("user_id", user.id)
      .order("position", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    await supabase.from("list_follows").upsert({ user_id: user.id, list_id: Number(listId), position: (last?.position ?? -1) + 1 });
  } else {
    await supabase.from("list_follows").delete().eq("user_id", user.id).eq("list_id", Number(listId));
  }
  refresh();
}

/** Shows a list you follow on Home, or keeps it away from there. You go on following it. */
export async function setListOnHome(listId: string, shown: boolean): Promise<{ ok: boolean }> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { error } = await supabase.from("list_follows").update({ on_home: shown }).eq("user_id", user.id).eq("list_id", Number(listId));
  refresh();
  return { ok: !error };
}

/** The order of the lists you follow, first to last. */
export async function setHomeOrder(listIds: string[]): Promise<{ ok: boolean }> {
  if (!Array.isArray(listIds) || listIds.length > 1000 || !listIds.every((id) => typeof id === "string" && idOk(id))) return { ok: false };
  const { supabase } = await requireUser("/home");
  const { error } = await supabase.rpc("my_home_order", { p_list_ids: listIds.map(Number) });
  refresh();
  return { ok: !error };
}

/** Adds a theme to Home or takes it off. `byLists`: that is what your lists say anyway, so there is no choice to keep. */
export async function setHomeTheme(themeId: number, shown: boolean, byLists: boolean): Promise<{ ok: boolean }> {
  if (!Number.isInteger(themeId) || themeId < 1) return { ok: false };
  const { supabase, user } = await requireUser("/home");
  const { error } = byLists
    ? await supabase.from("user_themes").delete().eq("user_id", user.id).eq("theme_id", themeId)
    : await supabase.from("user_themes").upsert({ user_id: user.id, theme_id: themeId, shown, chosen_at: new Date().toISOString() }, { onConflict: "user_id,theme_id" });
  refresh();
  return { ok: !error };
}

/** A tick on a list: a log without a date. Unticking removes only a bare tick: no date, details, names or photos. */
export async function setTick(entityId: string, on: boolean, from: string) {
  if (!idOk(entityId)) return { ok: false };
  const { supabase } = await requireUser(from);
  const { data, error } = await supabase.rpc("my_tick", { p_entity: Number(entityId), p_on: on });
  if (error) return { ok: false };
  if (data === "has-details") return { ok: false, reason: "has-details" as const };
  // Only the profile reads the kept progress; the tick doesn't wait for it.
  after(async () => { await supabase.rpc("recompute_my_progress"); });
  refresh();
  return { ok: true };
}

export type Through = { n: number; items: { id: string; name: string; slug: string; type: string; year: number | null }[] };

/** The logs that tick this thing without a log of its own. */
export async function whyTicked(entityId: string): Promise<Through> {
  if (!idOk(entityId)) return { n: 0, items: [] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_through", { p_entity_id: Number(entityId) });
  if (error) throw new Error("Could not load.");
  return data as Through;
}

/** Unticks, on one list, a thing that is ticked through another log. The logs stay; ticking the thing itself undoes it. */
export async function untickOnList(listId: string, entityId: string, from: string) {
  if (!idOk(listId) || !idOk(entityId)) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { error } = await supabase.from("list_tick_exceptions").upsert(
    { user_id: user.id, list_id: Number(listId), entity_id: Number(entityId) },
    { onConflict: "user_id,list_id,entity_id", ignoreDuplicates: true },
  );
  if (error) return { ok: false };
  await supabase.rpc("recompute_my_progress");
  refresh();
  return { ok: true };
}

/** The line about ticks through other logs was on screen: don't show it again. No refresh, so it stays during this visit. */
export async function explained(subject: "list" | "entity" | "share", id: string) {
  if (!idOk(id) || !["list", "entity", "share"].includes(subject)) return;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (typeof sub !== "string") return;
  await supabase.from("tick_explained").upsert(
    { user_id: sub, subject, subject_id: Number(id) }, { onConflict: "user_id,subject,subject_id", ignoreDuplicates: true },
  );
}

export type LogInput = {
  entityId: string;
  /** Edit exactly this log: the form came filled in with it, so every field is written as sent. */
  logId?: string;
  status: "logged" | "wishlisted";
  year?: number | null; month?: number | null; day?: number | null;
  rating?: number | null; note?: string; private?: boolean;
  mode?: string | null;
  companions?: string[];
  fields?: Record<string, unknown>;
};

const MODES = new Set(["driven", "owned", "passenger", "attended", "watched", "default"]);
const FIELD_KEYS = new Set(["series", "stand", "progress", "best_dish", "venue", "generation"]);

type Progress = { listId: string; slug: string; name: string; done: number; total: number };
export type SaveResult = { ok: boolean; error?: string; moved?: Progress[]; finished?: string | null };

/** Saves a log. `my_save_log()` does it in one step and says which lists moved; this only cleans what the form sent. */
export async function saveLog(input: LogInput): Promise<SaveResult> {
  if (!idOk(input.entityId)) return { ok: false, error: "Unknown thing." };
  if (input.logId && !idOk(input.logId)) return { ok: false, error: "Unknown log." };
  const { supabase } = await requireUser(`/e/${input.entityId}`);

  let on: string | null = null;
  let precision: "unknown" | "year" | "month" | "day" = "unknown";
  const y = input.year ?? null;
  if (y && y >= 1900 && y <= 2100) {
    const m = input.month && input.month >= 1 && input.month <= 12 ? input.month : null;
    const d = m && input.day && input.day >= 1 ? Math.min(input.day, new Date(y, m, 0).getDate()) : null;
    on = `${y}-${String(m ?? 1).padStart(2, "0")}-${String(d ?? 1).padStart(2, "0")}`;
    precision = d ? "day" : m ? "month" : "year";
  }
  const rating = input.rating && input.rating >= 1 && input.rating <= 10 ? Math.round(input.rating) : null;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input.fields ?? {})) {
    if (FIELD_KEYS.has(k) && v !== "" && v != null) fields[k] = v;
  }
  const { data, error } = await supabase.rpc("my_save_log", { p: {
    entity: input.entityId, log: input.logId ?? null, status: input.status === "wishlisted" ? "wishlisted" : "logged",
    on, precision, rating, note: String(input.note ?? "").trim().slice(0, 2000) || null, visibility: input.private ? "private" : "friends",
    mode: input.mode && MODES.has(input.mode) ? input.mode : "default", fields,
    with: (input.companions ?? []).map((n) => String(n).trim().slice(0, 80)).filter(Boolean).slice(0, 20),
  } });
  const saved = data as { error?: "logged" | "gone"; moved?: Progress[] } | null;
  if (error || !saved) return { ok: false, error: "Could not save." };
  if (saved.error) return { ok: false, error: saved.error === "logged" ? "You have logged this already." : "This log is gone." };
  // Only the profile reads the kept progress; the save doesn't wait for it.
  after(async () => { await supabase.rpc("recompute_my_progress"); });
  refresh();
  const moved = saved.moved ?? [];
  return { ok: true, moved, finished: moved.find((l) => l.total > 0 && l.done >= l.total)?.slug ?? null };
}

/** Adds a part of a list (a continent, country or city) to the lines below it on Home, or takes it off. */
export async function setPartOnHome(listId: string, partId: string, shown: boolean, from: string): Promise<{ ok: boolean }> {
  if (!idOk(listId) || !idOk(partId)) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { error } = await supabase.from("list_part_choices").upsert(
    { user_id: user.id, list_id: Number(listId), part_id: Number(partId), shown, chosen_at: new Date().toISOString() },
    { onConflict: "user_id,list_id,part_id" },
  );
  refresh();
  return { ok: !error };
}

/** Folds the parts below a list on Home away, or opens them again. */
export async function setPartsFolded(listId: string, folded: boolean): Promise<{ ok: boolean }> {
  if (!idOk(listId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { error } = await supabase.from("user_list_settings").upsert(
    { user_id: user.id, list_id: Number(listId), parts_folded: folded, updated_at: new Date().toISOString() }, { onConflict: "user_id,list_id" },
  );
  refresh();
  return { ok: !error };
}

/** "Add a year" on a log that has no date: sets only the year. */
export async function setLogYear(logId: string, year: number, from: string) {
  if (!idOk(logId) || !Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { data, error } = await supabase.from("logs")
    .update({ occurred_on: `${year}-01-01`, occurred_precision: "year", updated_at: new Date().toISOString() })
    .eq("id", Number(logId)).eq("user_id", user.id).is("occurred_on", null).select("id");
  if (error || !data?.length) return { ok: false };
  refresh();
  return { ok: true };
}

/** Removes one of your logs with its photos (files too), then counts again. Ticks through it go with it. */
export async function removeLog(logId: string) {
  if (!idOk(logId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { data: log } = await supabase.from("logs").select("id,entity_id,log_photos(storage_path)")
    .eq("id", Number(logId)).eq("user_id", user.id).maybeSingle();
  if (!log) return { ok: false };
  const paths = ((log.log_photos as { storage_path: string }[] | null) ?? []).map((p) => p.storage_path)
    .filter((p) => p.startsWith(`${user.id}/`));
  if (paths.length) {
    await supabase.from("log_photos").delete().eq("log_id", log.id);
    await supabase.storage.from("log-photos").remove(paths);
  }
  await supabase.from("log_companions").delete().eq("log_id", log.id);
  const { error } = await supabase.from("logs").delete().eq("id", log.id).eq("user_id", user.id);
  if (error) return { ok: false };
  await supabase.rpc("recompute_my_progress");
  refresh();
  return { ok: true };
}
