"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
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

export async function setFollow(listId: string, follow: boolean, from: string) {
  if (!idOk(listId)) return;
  const { supabase, user } = await requireUser(from);
  if (follow) {
    const { count } = await supabase.from("list_follows").select("list_id", { count: "exact", head: true }).eq("user_id", user.id);
    await supabase.from("list_follows").upsert({ user_id: user.id, list_id: Number(listId), position: count ?? 0 });
  } else {
    await supabase.from("list_follows").delete().eq("user_id", user.id).eq("list_id", Number(listId));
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

export type LogInput = {
  entityId: string;
  status: "logged" | "wishlisted";
  year?: number | null; month?: number | null; day?: number | null;
  rating?: number | null; note?: string; private?: boolean;
  mode?: string | null;
  companions?: string[];
  fields?: Record<string, unknown>;
};

const MODES = new Set(["driven", "owned", "passenger", "attended", "watched", "default"]);
const FIELD_KEYS = new Set(["series", "stand", "progress", "best_dish", "venue", "generation"]);

export async function saveLog(input: LogInput) {
  if (!idOk(input.entityId)) return { ok: false, error: "Unknown thing." };
  const { supabase, user } = await requireUser(`/e/${input.entityId}`);

  let occurred_on: string | null = null;
  let occurred_precision: "unknown" | "year" | "month" | "day" = "unknown";
  const y = input.year ?? null;
  if (y && y >= 1900 && y <= 2100) {
    const m = input.month && input.month >= 1 && input.month <= 12 ? input.month : null;
    const d = m && input.day && input.day >= 1 && input.day <= 31 ? input.day : null;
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

  // Things you do once get one log, updated in place; repeatable categories get a new log per visit.
  const { data: ent } = await supabase.from("entities").select("entity_types(repeatable)").eq("id", row.entity_id).maybeSingle();
  const repeatable = !!(ent as unknown as { entity_types: { repeatable: boolean } | null } | null)?.entity_types?.repeatable;
  const { data: existing } = await supabase.from("logs").select("id,occurred_on").eq("user_id", user.id).eq("entity_id", row.entity_id);
  const bareTick = (existing ?? []).find((l) => !l.occurred_on);
  const reuse = !repeatable ? existing?.[0] : row.status === "logged" ? bareTick : undefined;

  let logId: number | null = null;
  if (reuse) {
    const { error } = await supabase.from("logs").update({ ...row, updated_at: new Date().toISOString() }).eq("id", reuse.id);
    if (error) return { ok: false, error: "Could not save." };
    logId = reuse.id as number;
  } else {
    const { data, error } = await supabase.from("logs").insert(row).select("id").single();
    if (error) return { ok: false, error: "Could not save." };
    logId = data.id as number;
  }

  const names = (input.companions ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 20);
  await supabase.from("log_companions").delete().eq("log_id", logId);
  if (names.length) await supabase.from("log_companions").insert(names.map((n) => ({ log_id: logId, companion_name: n.slice(0, 80) })));

  await supabase.rpc("recompute_my_progress");
  revalidatePath("/", "layout");
  return { ok: true };
}

/** The part of a list that counts for you (a continent or country), or the whole list with null. */
export async function setPart(listId: string, partId: string | null, from: string) {
  if (!idOk(listId) || (partId !== null && !idOk(partId))) return;
  const { supabase, user } = await requireUser(from);
  await supabase.from("user_list_settings").upsert(
    { user_id: user.id, list_id: Number(listId), part_id: partId === null ? null : Number(partId), updated_at: new Date().toISOString() },
    { onConflict: "user_id,list_id" },
  );
  revalidatePath("/", "layout");
}
