"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { followedName, type FollowChoices } from "@/lib/list-parts";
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

/** What somebody can follow of a list and follows now, or the parts with this name. Null when it didn't load. */
export async function followChoices(listId: string, part: string | null = null, q: string | null = null): Promise<FollowChoices | null> {
  if (!idOk(listId) || (part !== null && !idOk(part)) || (q !== null && typeof q !== "string")) return null;
  const [supabase, head] = [await createClient(), await headers()];
  // The country of the connection, for one of the first choices. It is not kept.
  const country = head.get("x-vercel-ip-country");
  const { data, error } = await supabase.rpc("my_follow_choices", {
    p_list: Number(listId), p_part: part && Number(part), p_country: country && /^[A-Z]{2}$/.test(country) ? country : null, p_q: q?.trim().slice(0, 60) ?? null,
  });
  return error ? null : (data as FollowChoices);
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
  const { supabase, user } = await requireUser(from);
  if (on) {
    const { data: existing } = await supabase.from("logs").select("id").eq("user_id", user.id)
      .eq("entity_id", Number(entityId)).eq("status", "logged").limit(1);
    if (!existing?.length) {
      const { error } = await supabase.from("logs").insert({
        user_id: user.id, entity_id: Number(entityId), status: "logged", visibility: "friends",
      });
      if (error) return { ok: false };
    }
  } else {
    const { data: bare, error: readError } = await supabase.from("logs").select("id,occurred_on,rating,note,mode,fields,log_companions(id),log_photos(id)")
      .eq("user_id", user.id).eq("entity_id", Number(entityId)).eq("status", "logged");
    if (readError) return { ok: false };
    const rows = bare ?? [];
    const removable = rows.filter((r) => !r.occurred_on && r.rating == null && !r.note && r.mode === "default"
      && Object.keys(r.fields ?? {}).length === 0 && !r.log_companions.length && !r.log_photos.length);
    if (removable.length !== rows.length) return { ok: false, reason: "has-details" as const };
    if (removable.length) {
      const { error } = await supabase.from("logs").delete().in("id", removable.map((r) => r.id));
      if (error) return { ok: false };
    }
  }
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
const FIELD_KEYS = new Set(["series", "stand", "progress", "best_dish", "venue", "generation", "flight", "cabin", "version", "lap_time"]);

type Progress = { listId: string; slug: string; name: string; done: number; total: number };
export type SaveResult = { ok: boolean; error?: string; moved?: Progress[]; finished?: string | null };

/** Counts on the lists you follow: read before and after a save to say what moved. */
async function followedProgress(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<Map<string, Progress>> {
  const [{ data: f }, { data }, { data: chosen }] = await Promise.all([
    supabase.from("list_follows").select("whole,lists(id,slug,name)").eq("user_id", userId),
    supabase.rpc("my_followed_progress"),
    supabase.from("list_part_choices").select("list_id,entities(canonical_name)").eq("user_id", userId).eq("shown", true),
  ]);
  const lists = ((f ?? []) as unknown as { whole: boolean; lists: { id: number; slug: string; name: string } | null }[]).flatMap((x) => (x.lists ? [{ ...x.lists, whole: x.whole }] : []));
  const parts = (id: number) => ((chosen ?? []) as unknown as { list_id: number; entities: { canonical_name: string } | null }[])
    .flatMap((x) => (x.list_id === id && x.entities ? [x.entities.canonical_name] : []));
  const out = new Map<string, Progress>();
  for (const r of (data ?? []) as { list_id: number; done: number; total: number }[]) {
    const l = lists.find((x) => x.id === r.list_id);
    if (l) out.set(String(l.id), { listId: String(l.id), slug: l.slug, name: followedName(l.name, l.whole ? null : parts(l.id)), done: r.done, total: r.total });
  }
  return out;
}

/** What a save changed: lists whose count went up, and the first one it finished. */
function diff(before: Map<string, Progress>, after: Map<string, Progress>): Pick<SaveResult, "moved" | "finished"> {
  const moved = [...after.values()].filter((a) => a.done > (before.get(a.listId)?.done ?? 0));
  const fin = moved.find((a) => a.total > 0 && a.done >= a.total);
  return { moved, finished: fin?.slug ?? null };
}

export async function saveLog(input: LogInput): Promise<SaveResult> {
  if (!idOk(input.entityId)) return { ok: false, error: "Unknown thing." };
  const { supabase, user } = await requireUser(`/e/${input.entityId}`);
  const before = await followedProgress(supabase, user.id);

  let occurred_on: string | null = null;
  let occurred_precision: "unknown" | "year" | "month" | "day" = "unknown";
  const y = input.year ?? null;
  if (y && y >= 1900 && y <= 2100) {
    const m = input.month && input.month >= 1 && input.month <= 12 ? input.month : null;
    const d = m && input.day && input.day >= 1 ? Math.min(input.day, new Date(y, m, 0).getDate()) : null;
    occurred_on = `${y}-${String(m ?? 1).padStart(2, "0")}-${String(d ?? 1).padStart(2, "0")}`;
    occurred_precision = d ? "day" : m ? "month" : "year";
  }
  const rating = input.rating && input.rating >= 1 && input.rating <= 10 ? Math.round(input.rating) : null;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input.fields ?? {})) {
    if (FIELD_KEYS.has(k) && v !== "" && v != null) fields[k] = v;
  }
  const row = {
    user_id: user.id, entity_id: Number(input.entityId),
    status: input.status === "wishlisted" ? "wishlisted" : "logged",
    occurred_on, occurred_precision, rating,
    note: input.note?.trim().slice(0, 2000) || null,
    visibility: input.private ? "private" : "friends",
    mode: input.mode && MODES.has(input.mode) ? input.mode : "default",
    fields,
  };

  if (input.logId) {
    if (!idOk(input.logId)) return { ok: false, error: "Unknown log." };
    const { user_id: _u, entity_id: _e, ...rest } = row;
    void _u; void _e;
    const { data: upd, error } = await supabase.from("logs").update({ ...rest, updated_at: new Date().toISOString() })
      .eq("id", Number(input.logId)).eq("user_id", user.id).eq("entity_id", row.entity_id).select("id");
    if (error || !upd?.length) return { ok: false, error: "Could not save." };
    const id = Number(input.logId);
    const names = (input.companions ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 20);
    await supabase.from("log_companions").delete().eq("log_id", id);
    if (names.length) await supabase.from("log_companions").insert(names.map((n) => ({ log_id: id, companion_name: n.slice(0, 80) })));
    const [now] = await Promise.all([followedProgress(supabase, user.id), supabase.rpc("recompute_my_progress")]);
    refresh();
    return { ok: true, ...diff(before, now) };
  }

  // Things you do once get one log, updated in place; repeatable categories get a new log per visit.
  // An update only changes what this form filled in, so saving never wipes an older date, stars or note.
  const { data: ent } = await supabase.from("entities").select("entity_types(repeatable)").eq("id", row.entity_id).maybeSingle();
  const repeatable = !!(ent as unknown as { entity_types: { repeatable: boolean } | null } | null)?.entity_types?.repeatable;
  type Old = { id: number; status: string; occurred_on: string | null; rating: number | null; note: string | null; fields: Record<string, unknown> | null };
  const { data: existingRows } = await supabase.from("logs").select("id,status,occurred_on,rating,note,fields")
    .eq("user_id", user.id).eq("entity_id", row.entity_id).order("created_at");
  const existing = (existingRows ?? []) as Old[];
  const logged = existing.filter((l) => l.status === "logged");
  const wish = existing.find((l) => l.status === "wishlisted");
  const bare = (l: Old) => l.status === "logged" && !l.occurred_on && l.rating == null && !l.note && Object.keys(l.fields ?? {}).length === 0;

  // A wish never turns a visit back into a wish.
  if (row.status === "wishlisted" && logged.length) return { ok: false, error: "You have logged this already." };
  const reuse: Old | undefined = row.status === "wishlisted" ? wish
    : !repeatable ? (logged[0] ?? wish)
    : (existing.find(bare) ?? wish);

  let logId: number | null = null;
  if (reuse) {
    const patch: Record<string, unknown> = {
      status: row.status, visibility: row.visibility, updated_at: new Date().toISOString(),
      fields: { ...(reuse.fields ?? {}), ...fields },
    };
    if (occurred_on) { patch.occurred_on = occurred_on; patch.occurred_precision = occurred_precision; }
    if (rating != null) patch.rating = rating;
    if (row.note) patch.note = row.note;
    if (row.mode !== "default") patch.mode = row.mode;
    const { error } = await supabase.from("logs").update(patch).eq("id", reuse.id);
    if (error) return { ok: false, error: "Could not save." };
    logId = reuse.id;
  } else {
    const { data, error } = await supabase.from("logs").insert(row).select("id").single();
    if (error) return { ok: false, error: "Could not save." };
    logId = data.id as number;
  }
  // A wish that became a visit is done with.
  if (row.status === "logged" && wish && wish.id !== logId) await supabase.from("logs").delete().eq("id", wish.id);

  const names = (input.companions ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 20);
  if (names.length) {
    await supabase.from("log_companions").delete().eq("log_id", logId);
    await supabase.from("log_companions").insert(names.map((n) => ({ log_id: logId, companion_name: n.slice(0, 80) })));
  }

  const [now] = await Promise.all([followedProgress(supabase, user.id), supabase.rpc("recompute_my_progress")]);
  refresh();
  return { ok: true, ...diff(before, now) };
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
