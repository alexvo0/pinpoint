"use server";

import { refresh, updateTag } from "next/cache";
import { EXPLORE } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import { MAX_NAMES, type Found, type ListFor, type NameMatch, type OwnResult, type Pick, type SameList } from "@/lib/own-lists";

// Every my_* database function checks that the list is the caller's own, so these actions only pass things on.
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const ERR = "That did not work. Try again.";

async function call<T>(fn: string, args: Record<string, unknown>, changes = true): Promise<OwnResult<T>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  // P0001 is a message written for people; anything else is not.
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : error.code === "42501" ? "Sign in again." : ERR };
  if (changes) {
    // Explore holds public lists of people too: a list that was made private must be gone at once.
    updateTag(EXPLORE);
    refresh();
  }
  return { ok: true, data: data as T };
}
const items = (picks: Pick[]) => picks.slice(0, MAX_NAMES).map((p) => (p.id !== undefined ? { id: String(p.id) } : { name: String(p.name) }));

export async function makeList(input: { name: string; category: string; picks: Pick[]; isPublic: boolean; details: string[] }) {
  return call<{ id: string; slug: string }>("my_new_list", {
    p_name: String(input.name), p_category: String(input.category), p_items: items(input.picks), p_public: input.isPublic === true, p_details: input.details.map(String),
  });
}
/** Gives the address of the list back, because it can follow the name. */
export async function saveOwnList(id: string, fields: {
  name?: string; description?: string; default_order?: string | null; category?: string; themes?: string[] | null; details?: string[]; visibility?: "private" | "public"; icon?: string | null; hue?: string | null;
}): Promise<OwnResult<string>> {
  return idOk(id) ? call("my_save_list", { p_id: Number(id), p_fields: fields }) : { ok: false, error: ERR };
}
export async function addToOwnList(id: string, picks: Pick[]): Promise<OwnResult<number>> {
  return idOk(id) ? call("my_list_add", { p_list: Number(id), p_items: items(picks) }) : { ok: false, error: ERR };
}
export async function removeFromOwnList(id: string, entity: string): Promise<OwnResult<null>> {
  return idOk(id) && idOk(entity) ? call("my_list_remove", { p_list: Number(id), p_entity: Number(entity) }) : { ok: false, error: ERR };
}
/** Moves a thing to a place in the ranking; null takes the ranking away. */
export async function moveOnOwnList(id: string, entity: string, to: number | null): Promise<OwnResult<null>> {
  if (!idOk(id) || !idOk(entity) || (to !== null && (!Number.isInteger(to) || to < 1 || to > 5000))) return { ok: false, error: ERR };
  return call("my_list_move", { p_list: Number(id), p_entity: Number(entity), p_to: to });
}
/** Asks Pinpoint to check a public list before enough people follow it. */
export async function askCheck(id: string): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_ask_check", { p_id: Number(id) }) : { ok: false, error: ERR };
}
/** The line below a thing, on this list. Empty takes it away. */
export async function noteOnOwnList(id: string, entity: string, note: string): Promise<OwnResult<null>> {
  return idOk(id) && idOk(entity) ? call("my_list_note", { p_list: Number(id), p_entity: Number(entity), p_note: String(note) }) : { ok: false, error: ERR };
}
/** Starts a list of your own with what is on this one. */
export async function copyList(id: string): Promise<OwnResult<{ id: string; slug: string }>> {
  return idOk(id) ? call("my_copy_list", { p_id: Number(id) }) : { ok: false, error: ERR };
}
export async function listsFor(entity: string): Promise<OwnResult<ListFor[]>> {
  return idOk(entity) ? call("my_lists_for", { p_entity: Number(entity) }, false) : { ok: false, error: ERR };
}
export async function sameList(ids: string[]): Promise<OwnResult<SameList | null>> {
  return ids.every(idOk) ? call("my_same_list", { p_ids: ids.slice(0, MAX_NAMES).map(Number) }, false) : { ok: false, error: ERR };
}
export async function settleSuggestion(id: string, used: boolean): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_settle_suggestion", { p_id: Number(id), p_used: used === true }) : { ok: false, error: ERR };
}
/** These messages were on screen. The page you are reading keeps them until you leave. */
export async function noticesSeen(ids: string[]): Promise<void> {
  if (!Array.isArray(ids) || ids.length > 50 || !ids.every(idOk)) return;
  const supabase = await createClient();
  await supabase.from("notices").update({ seen_at: new Date().toISOString() }).in("id", ids.map(Number)).is("seen_at", null);
  // The dot on Profile goes.
  refresh();
}
export async function removeOwnList(id: string): Promise<OwnResult<null>> {
  return idOk(id) ? call("my_delete_list", { p_id: Number(id) }) : { ok: false, error: ERR };
}
export async function saveOwnThing(id: string, fields: { name: string; countries: string[] }): Promise<OwnResult<null>> {
  if (!idOk(id)) return { ok: false, error: ERR };
  return call("my_save_thing", { p_id: Number(id), p_fields: { name: String(fields.name), countries: fields.countries.map(String) } });
}
/** Looks pasted names up, a hundred at a time. */
export async function matchNames(names: string[]): Promise<OwnResult<NameMatch[]>> {
  const all = names.slice(0, MAX_NAMES).map(String);
  const parts = Array.from({ length: Math.ceil(all.length / 100) }, (_, i) => all.slice(i * 100, i * 100 + 100));
  const got = await Promise.all(parts.map((p) => call<NameMatch[]>("my_match", { p_names: p }, false)));
  const bad = got.find((g) => !g.ok);
  return bad && !bad.ok ? bad : { ok: true, data: got.flatMap((g) => (g.ok ? g.data : [])) };
}

/** Things by name while you type: what search finds, and what you added yourself. */
export async function findThings(q: string): Promise<OwnResult<Found[]>> {
  const term = String(q).trim().slice(0, 80);
  if (term.length < 2) return { ok: true, data: [] };
  const [hits, own] = await Promise.all([
    call<Found[]>("search_things", { p_q: term, p_limit: 12 }, false),
    call<NameMatch[]>("my_match", { p_names: [term] }, false),
  ]);
  if (!hits.ok) return hits;
  const more = own.ok ? own.data.flatMap((m) => m.exact ?? m.like ?? []) : [];
  const seen = new Set<string>();
  const list = [...(own.ok ? own.data.flatMap((m) => m.exact ?? []) : []), ...hits.data, ...more];
  return { ok: true, data: list.filter((h) => !seen.has(h.id) && seen.add(h.id)).slice(0, 14).map(({ id, name, type, country }) => ({ id, name, type, country: country ?? null })) };
}
