"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { followKey, fullName, listHref, readFollows, readProgress } from "@/lib/follows";
import { createClient } from "@/lib/supabase/server";

async function requireUser(next: string) {
  const supabase = await createClient();
  // getClaims checks the token locally, so a tick costs no round trip to the Auth server.
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (typeof sub !== "string") redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user: { id: sub } };
}

const idOk = (v: string) => /^\d{1,18}$/.test(v);

/** Follows a list, or with a part only that part of it (a continent, country or city), as a row of its own on Home. */
export async function setFollow(listId: string, follow: boolean, from: string, partId: string | null = null) {
  if (!idOk(listId) || (partId !== null && !idOk(partId))) return;
  const { supabase, user } = await requireUser(from);
  const list = Number(listId), part = partId === null ? null : Number(partId);
  if (follow) {
    // A list and its parts share one place on Home; the first of them goes to the end.
    const [{ data: whole }, { data: parts }] = await Promise.all([
      supabase.from("list_follows").select("list_id,position").eq("user_id", user.id),
      supabase.from("list_part_follows").select("list_id,position").eq("user_id", user.id),
    ]);
    const all = [...(whole ?? []), ...(parts ?? [])] as { list_id: number; position: number }[];
    const same = all.filter((r) => r.list_id === list).map((r) => r.position);
    const position = same.length ? Math.min(...same) : Math.max(-1, ...all.map((r) => r.position)) + 1;
    // Already following: leave the row as it is.
    if (part === null) {
      await supabase.from("list_follows").upsert({ user_id: user.id, list_id: list, position }, { onConflict: "user_id,list_id", ignoreDuplicates: true });
    } else {
      await supabase.from("list_part_follows").upsert(
        { user_id: user.id, list_id: list, part_id: part, position }, { onConflict: "user_id,list_id,part_id", ignoreDuplicates: true });
    }
  } else if (part === null) {
    await supabase.from("list_follows").delete().eq("user_id", user.id).eq("list_id", list);
  } else {
    await supabase.from("list_part_follows").delete().eq("user_id", user.id).eq("list_id", list).eq("part_id", part);
  }
  revalidatePath("/", "layout");
}

/** A tick on a list: a log without a date. Unticking removes only a bare tick (no date, no fields). */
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
    const { data: bare } = await supabase.from("logs").select("id,occurred_on,rating,note,fields")
      .eq("user_id", user.id).eq("entity_id", Number(entityId)).eq("status", "logged");
    const rows = bare ?? [];
    const removable = rows.filter((r) => !r.occurred_on && r.rating == null && !r.note && Object.keys(r.fields ?? {}).length === 0);
    if (removable.length !== rows.length) return { ok: false, reason: "has-details" as const };
    if (removable.length) await supabase.from("logs").delete().in("id", removable.map((r) => r.id));
  }
  await supabase.rpc("recompute_my_progress");
  revalidatePath("/", "layout");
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
  revalidatePath("/", "layout");
  return { ok: true };
}

/** The line about ticks through other logs was on screen: don't show it again. No refresh, so it stays during this visit. */
export async function explained(subject: "list" | "entity", id: string) {
  if (!idOk(id) || (subject !== "list" && subject !== "entity")) return;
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

/** A list you follow, or a part of one, and where it stands. */
type Moved = { key: string; href: string; name: string; done: number; total: number };
/** `finished` is the address of the list or part this save completed. */
export type SaveResult = { ok: boolean; error?: string; moved?: Moved[]; finished?: string | null };

/** Counts on the lists and parts you follow: read before and after a save to say what moved. */
async function followedProgress(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<Map<string, Moved>> {
  const rows = await readFollows<{ id: number; slug: string; name: string }>(supabase, userId, "id,slug,name");
  const prog = await readProgress(supabase, rows.map((r) => ({ listId: r.list.id, partId: r.part?.id })));
  return new Map(rows.flatMap(({ list, part }) => {
    const key = followKey(list.id, part?.id), p = prog.get(key);
    return p ? [[key, { key, href: listHref(list.slug, part?.id), name: fullName(list.name, part), ...p }] as const] : [];
  }));
}

/** What a save changed: lists and parts whose count went up, and the first one it finished. */
function diff(before: Map<string, Moved>, after: Map<string, Moved>): Pick<SaveResult, "moved" | "finished"> {
  const moved = [...after.values()].filter((a) => a.done > (before.get(a.key)?.done ?? 0));
  const fin = moved.find((a) => a.total > 0 && a.done >= a.total);
  return { moved, finished: fin?.href ?? null };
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
    await supabase.rpc("recompute_my_progress");
    revalidatePath("/", "layout");
    return { ok: true, ...diff(before, await followedProgress(supabase, user.id)) };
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

  await supabase.rpc("recompute_my_progress");
  revalidatePath("/", "layout");
  return { ok: true, ...diff(before, await followedProgress(supabase, user.id)) };
}

/** "Add a year" on a log that has no date: sets only the year. */
export async function setLogYear(logId: string, year: number, from: string) {
  if (!idOk(logId) || !Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) return { ok: false };
  const { supabase, user } = await requireUser(from);
  const { data, error } = await supabase.from("logs")
    .update({ occurred_on: `${year}-01-01`, occurred_precision: "year", updated_at: new Date().toISOString() })
    .eq("id", Number(logId)).eq("user_id", user.id).is("occurred_on", null).select("id");
  if (error || !data?.length) return { ok: false };
  revalidatePath("/", "layout");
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
  revalidatePath("/", "layout");
  return { ok: true };
}
