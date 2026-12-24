"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { withFlags } from "@/lib/countries";
import { followedName, type FollowChoices } from "@/lib/list-parts";
import { createClient } from "@/lib/supabase/server";
import { CURRENCIES, priceOf, type Price } from "@/lib/currency";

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

/** What somebody can follow of a list and follows now, or the parts with this name. Null when it didn't load. */
export async function followChoices(listId: string, part: string | null = null, q: string | null = null): Promise<FollowChoices | null> {
  if (!idOk(listId) || (part !== null && !idOk(part)) || (q !== null && typeof q !== "string")) return null;
  const [supabase, head] = [await createClient(), await headers()];
  // The country of the connection, for one of the first choices. It is not kept.
  const country = head.get("x-vercel-ip-country");
  const { data, error } = await supabase.rpc("my_follow_choices", {
    p_list: Number(listId), p_part: part && Number(part), p_country: country && /^[A-Z]{2}$/.test(country) ? country : null, p_q: q?.trim().slice(0, 60) ?? null,
  });
  if (error || !data) return null;
  const choices = data as FollowChoices;
  return { ...choices, parts: await withFlags(supabase, choices.parts) };
}

/** Follows a list. When it should ask which part first, nothing happens yet and the choices come back. `part`: the one on screen. */
export async function followOrAsk(listId: string, part: string | null, from: string): Promise<{ ok: boolean; ask?: FollowChoices }> {
  if (!idOk(listId)) return { ok: false };
  await requireUser(from);
  const c = await followChoices(listId, part);
  if (!c) return { ok: false };
  if (c.mode === "part" || (c.mode === "both" && c.parts.some((p) => p.id === part))) return { ok: true, ask: c };
  return setFollow(listId, true, [], from);
}

/** Follows the whole list, or only these parts of it. Not whole and no parts: stops following. */
export async function setFollow(listId: string, whole: boolean, parts: string[], from: string): Promise<{ ok: boolean }> {
  if (!idOk(listId) || !Array.isArray(parts) || parts.length > 100 || !parts.every((p) => typeof p === "string" && idOk(p))) return { ok: false };
  const { supabase } = await requireUser(from);
  const { error } = await supabase.rpc("my_follow", { p_list: Number(listId), p_whole: whole === true, p_parts: parts.map(Number) });
  refresh();
  return { ok: !error };
}

/** One part on or off: a line below a list you follow whole, or else what you follow. `position` puts it back where it was. */
export async function setPartFollow(listId: string, partId: string, on: boolean, from: string, position: number | null = null): Promise<{ ok: boolean; position: number | null }> {
  if (!idOk(listId) || !idOk(partId) || (position !== null && !Number.isInteger(position))) return { ok: false, position: null };
  const { supabase } = await requireUser(from);
  const { data, error } = await supabase.rpc("my_follow_part", { p_list: Number(listId), p_part: Number(partId), p_on: on === true, p_position: position });
  refresh();
  return { ok: !error, position: (data as { position: number | null } | null)?.position ?? null };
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
  const { supabase } = await requireUser("/?edit=1");
  const { error } = await supabase.rpc("my_home_order", { p_list_ids: listIds.map(Number) });
  refresh();
  return { ok: !error };
}

/** Adds a theme to Home or takes it off. `byLists`: that is what your lists say anyway, so there is no choice to keep. */
export async function setHomeTheme(themeId: number, shown: boolean, byLists: boolean): Promise<{ ok: boolean }> {
  if (!Number.isInteger(themeId) || themeId < 1) return { ok: false };
  const { supabase, user } = await requireUser("/?edit=1");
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
  /** A new visit, never the details of a bare tick. */
  another?: boolean;
  status: "logged" | "wishlisted";
  year?: number | null; month?: number | null; day?: number | null;
  rating?: number | null; note?: string; private?: boolean;
  mode?: string | null;
  companions?: string[];
  fields?: Record<string, unknown>;
  /** What you paid. Null takes it off. */ price?: Price | null;
};

const MODES = new Set(["driven", "owned", "passenger", "attended", "watched", "default"]);
const FIELD_KEYS = new Set(["series", "stand", "progress", "best_dish", "venue", "generation", "flight", "cabin", "version", "lap_time"]);

export type Progress = { listId: string; slug: string; name: string; done: number; total: number };
export type SaveResult = { ok: boolean; error?: string; moved?: Progress[]; finished?: string | null };

/** Calls a list by what you follow of it: "McDonald's, Amsterdam" when that is all. */
async function asFollowed(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, moved: Progress[]): Promise<Progress[]> {
  if (!moved.length) return moved;
  const ids = moved.map((l) => Number(l.listId));
  const [{ data: inParts }, { data: chosen }] = await Promise.all([
    supabase.from("list_follows").select("list_id").eq("user_id", userId).eq("whole", false).in("list_id", ids),
    supabase.from("list_part_choices").select("list_id,entities(canonical_name)").eq("user_id", userId).eq("shown", true).in("list_id", ids)
      .order("chosen_at").order("part_id"),
  ]);
  const only = new Set(((inParts ?? []) as { list_id: number }[]).map((f) => String(f.list_id)));
  const parts = (chosen ?? []) as unknown as { list_id: number; entities: { canonical_name: string } | null }[];
  return moved.map((l) => (only.has(l.listId)
    ? { ...l, name: followedName(l.name, parts.flatMap((p) => (String(p.list_id) === l.listId && p.entities ? [p.entities.canonical_name] : []))) } : l));
}

/** Saves a log. `my_save_log()` does it in one step and says which lists moved; this only cleans what the form sent. */
export async function saveLog(input: LogInput): Promise<SaveResult> {
  if (!idOk(input.entityId)) return { ok: false, error: "Unknown thing." };
  if (input.logId && !idOk(input.logId)) return { ok: false, error: "Unknown log." };
  const { supabase, user } = await requireUser(`/e/${input.entityId}`);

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
  const paid = input.price && Number(input.price.amount);
  const price = paid && paid > 0 && paid < 1e10 && CURRENCIES.includes(input.price!.currency) ? { amount: Math.round(paid * 100) / 100, currency: input.price!.currency } : null;
  const { data, error } = await supabase.rpc("my_save_log", { p: {
    entity: input.entityId, log: input.logId ?? null, another: input.another === true, status: input.status === "wishlisted" ? "wishlisted" : "logged",
    on, precision, rating, note: String(input.note ?? "").trim().slice(0, 2000) || null, visibility: input.private ? "private" : "friends",
    mode: input.mode && MODES.has(input.mode) ? input.mode : "default", fields, price,
    with: (input.companions ?? []).map((n) => String(n).trim().slice(0, 80)).filter(Boolean).slice(0, 20),
  } });
  const saved = data as { error?: "logged" | "gone"; moved?: Progress[] } | null;
  if (error || !saved) return { ok: false, error: "Could not save." };
  if (saved.error) return { ok: false, error: saved.error === "logged" ? "You have logged this already." : "This log is gone." };
  // Only the profile reads the kept progress; the save doesn't wait for it.
  after(async () => { await supabase.rpc("recompute_my_progress"); });
  refresh();
  const moved = await asFollowed(supabase, user.id, saved.moved ?? []);
  return { ok: true, moved, finished: moved.find((l) => l.total > 0 && l.done >= l.total)?.slug ?? null };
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

type Db = Awaited<ReturnType<typeof requireUser>>["supabase"];
type LogRow = { id: number; log_photos: { storage_path: string }[] | null };

/** Deletes these logs of yours with their photos (files too), then counts again. Ticks through them go with them. */
async function deleteLogs(supabase: Db, userId: string, logs: LogRow[]): Promise<boolean> {
  const ids = logs.map((l) => l.id);
  const paths = logs.flatMap((l) => l.log_photos ?? []).map((p) => p.storage_path).filter((p) => p.startsWith(`${userId}/`));
  if (paths.length) {
    await supabase.from("log_photos").delete().in("log_id", ids);
    await supabase.storage.from("log-photos").remove(paths);
  }
  // Who was there goes with the log (on delete cascade).
  const { error } = await supabase.from("logs").delete().in("id", ids).eq("user_id", userId);
  if (error) return false;
  after(async () => { await supabase.rpc("recompute_my_progress"); });
  refresh();
  return true;
}

/** Removes one of your logs with its photos. */
export async function removeLog(logId: string) {
  if (!idOk(logId)) return { ok: false };
  const { supabase, user } = await requireUser("/");
  const { data: log } = await supabase.from("logs").select("id,log_photos(storage_path)")
    .eq("id", Number(logId)).eq("user_id", user.id).maybeSingle();
  return { ok: !!log && await deleteLogs(supabase, user.id, [log as LogRow]) };
}

/** A log as it was before it was taken off, to put it back as it stood. */
export type TakenOff = {
  entityId: string; status: "logged" | "wishlisted"; on: string | null; precision: string; rating: number | null; note: string | null;
  visibility: string; mode: string; fields: Record<string, unknown>; with: string[]; price: Price | null; createdAt: string;
};
export type Unlogged = { ok: boolean; /** Can't be undone, so this has to be asked first. */ ask?: { visits: number; photos: number }; back?: TakenOff };

/**
 * Takes something off again: your log of it, or the wish. One log without photos goes at once and comes back in the answer,
 * for Undo. Several visits or photos can't be brought back, so without `sure` nothing happens and the numbers come back.
 */
export async function unlog(entityId: string, status: "logged" | "wishlisted", sure = false): Promise<Unlogged> {
  if (!idOk(entityId) || (status !== "logged" && status !== "wishlisted")) return { ok: false };
  const { supabase, user } = await requireUser(`/e/${entityId}`);
  const { data, error } = await supabase.from("logs")
    .select("id,occurred_on,occurred_precision,rating,note,visibility,mode,fields,created_at,log_companions(companion_name),log_photos(storage_path),log_prices(amount,currency)")
    .eq("user_id", user.id).eq("entity_id", Number(entityId)).eq("status", status).order("id", { referencedTable: "log_companions" });
  if (error) return { ok: false };
  if (!data.length) { refresh(); return { ok: true }; }
  const photos = data.reduce((n, l) => n + (l.log_photos?.length ?? 0), 0);
  if (!sure && (data.length > 1 || photos > 0)) return { ok: true, ask: { visits: data.length, photos } };
  if (!(await deleteLogs(supabase, user.id, data as LogRow[]))) return { ok: false };
  const l = data[0];
  return data.length > 1 || photos > 0 ? { ok: true } : {
    ok: true, back: {
      entityId, status, on: l.occurred_on, precision: l.occurred_precision, rating: l.rating, note: l.note, visibility: l.visibility, mode: l.mode,
      fields: l.fields ?? {}, with: (l.log_companions ?? []).map((c: { companion_name: string }) => c.companion_name),
      price: priceOf(l.log_prices), createdAt: l.created_at,
    },
  };
}

/** Undo of `unlog()`: the same log again, also in its old place among logs without a date. */
export async function putBack(b: TakenOff): Promise<{ ok: boolean }> {
  if (!b || !idOk(b.entityId)) return { ok: false };
  const { supabase, user } = await requireUser(`/e/${b.entityId}`);
  const { data, error } = await supabase.rpc("my_save_log", { p: {
    entity: b.entityId, log: null, status: b.status, on: b.on, precision: b.precision, rating: b.rating, note: b.note, visibility: b.visibility, mode: b.mode,
    fields: b.fields, with: b.with, price: b.price,
  } });
  const id = (data as { id?: string } | null)?.id;
  if (error || !id) return { ok: false };
  const made = new Date(b.createdAt);
  if (made.getTime() < Date.now()) await supabase.from("logs").update({ created_at: b.createdAt }).eq("id", Number(id)).eq("user_id", user.id);
  after(async () => { await supabase.rpc("recompute_my_progress"); });
  refresh();
  return { ok: true };
}
