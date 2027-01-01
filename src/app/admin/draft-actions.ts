"use server";

import { refresh, revalidatePath, updateTag } from "next/cache";
import { isAdmin } from "@/lib/admin";
import { CATALOGUE } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import type { Draft, DraftCheck, DraftResult, DraftShow, DraftStep, NewUnder } from "@/lib/admin-types";

// Lists that wait to be looked at. Nobody sees them, so only going live and undoing it clear what the app keeps.
// Each database function checks that the caller is an admin.
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const ERR = "That did not work.";

async function call(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (!error) return { data, error: null };
  return { data: null, error: error.code === "P0001" ? `${error.message}.` : error.code === "42501" ? "Sign in again." : error.code === "57014" ? "The database took too long, so this step was undone. Nothing is lost." : `${ERR.slice(0, -1)}: ${error.message}` };
}
async function answered(id: string, fn: string, args: Record<string, unknown>): Promise<DraftResult> {
  const { error } = await call(fn, args);
  if (error) return { ok: false, error };
  const now = await call("admin_draft", { p_id: Number(id) });
  return now.data ? { ok: true, draft: now.data as Draft } : { ok: false, error: now.error ?? ERR };
}

export async function saveDraft(id: string, fields: { name?: string; category?: string | null; under?: { key: string } | NewUnder; questions?: Record<string, string | number>; groups?: Record<string, string>; check?: Pick<DraftCheck, "part_of" | "bigger" | "famous"> }): Promise<DraftResult> {
  return idOk(id) ? answered(id, "admin_draft_save", { p_id: Number(id), p_fields: fields }) : { ok: false, error: ERR };
}
export async function answerDraft(id: string, thing: string, answer: "on" | "off" | "closed"): Promise<DraftResult> {
  return idOk(id) && idOk(thing) ? answered(id, "admin_draft_answer", { p_thing: Number(thing), p_answer: answer }) : { ok: false, error: ERR };
}
export async function answerPair(id: string, a: string, b: string, answer: "one" | "two"): Promise<DraftResult> {
  return idOk(id) && idOk(a) && idOk(b) ? answered(id, "admin_draft_pair", { p_a: Number(a), p_b: Number(b), p_answer: answer }) : { ok: false, error: ERR };
}
export async function draftThings(id: string, show: string, q: string, offset: number): Promise<DraftShow | null> {
  if (!idOk(id) || !Number.isInteger(offset)) return null;
  const { data } = await call("admin_draft_things", { p_id: Number(id), p_show: show, p_q: q.slice(0, 100), p_offset: offset, p_limit: 20 });
  return data as DraftShow | null;
}
/** Off To review, or back on it. */
export async function removeDraft(id: string, away: boolean): Promise<{ error: string | null }> {
  if (!idOk(id)) return { error: ERR };
  const { error } = await call("admin_draft_remove", { p_id: Number(id), p_away: away });
  if (!error) refresh();
  return { error };
}
/** Puts it live, or takes it back. The work itself is done by draftStep(), again and again until that says it is ready. */
export async function startDraft(id: string, go: boolean): Promise<{ error: string | null }> {
  if (!idOk(id)) return { error: ERR };
  const { error } = await call("admin_draft_start", { p_id: Number(id), p_go: go });
  if (!error && !go) updateTag(CATALOGUE);
  return { error };
}
/** `quiet`: one of several lists. clearDrafts() then clears what the app keeps, once for all of them. */
export async function draftStep(id: string, quiet = false): Promise<DraftStep> {
  if (!idOk(id)) return { ok: false, error: ERR };
  const { data, error } = await call("admin_draft_step", { p_id: Number(id) });
  if (error) return { ok: false, error };
  const now = data as { ready: boolean; done: number; left: number };
  if (now.ready && !quiet) clear();
  return { ok: true, ...now };
}
function clear() {
  updateTag("categories");
  updateTag(CATALOGUE);
  revalidatePath("/", "layout");
}
export async function clearDrafts() {
  if (await isAdmin()) clear();
}
