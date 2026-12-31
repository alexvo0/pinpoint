"use server";

import { revalidatePath, updateTag } from "next/cache";
import { CATALOGUE } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";
import type { DoubleThing } from "@/lib/doubles";
import { getNewNames, isAdmin } from "@/lib/admin";
import { lookUp } from "@/lib/wikidata-look";
import type { AnswerRow, CategoryFields, ChoiceScope, FoundName, Item, ListChanges, Match, NameAnswer, NewName, Op, Ref, Result, Settled } from "@/lib/admin-types";
import type { Fields } from "@/lib/facts";

// Each database function checks that the caller is an admin, so these actions only pass things on.
const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const ERR = "That did not work.";
const BAD: Result = { ok: false, error: ERR };

async function edit(fn: string, args: Record<string, unknown>): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  // P0001 is a message written for people; anything else is not.
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : error.code === "42501" ? "Sign in again." : ERR };
  if (/categor|undo/.test(fn)) updateTag("categories");
  updateTag(CATALOGUE);
  revalidatePath("/", "layout");
  return { ok: true, edit: data == null ? null : String(data) };
}

export async function saveEntity(id: string, fields: Fields) {
  return idOk(id) ? edit("admin_save_entity", { p_id: Number(id), p_fields: fields }) : BAD;
}
export async function applySourceValue(id: string, field: string) {
  return idOk(id) ? edit("admin_use_source", { p_id: Number(id), p_field: field }) : BAD;
}
/** Another photo, another crop of the same one, or with null no photo. */
export async function savePhoto(id: string, photo: { x: number; y: number; path?: string; size?: number; format?: "webp" | "jpg" } | null) {
  return idOk(id) ? edit("admin_save_photo", { p_id: Number(id), p_photo: photo }) : BAD;
}
export async function mergeThings(from: string, into: string) {
  return idOk(from) && idOk(into) ? edit("admin_merge", { p_from: Number(from), p_into: Number(into) }) : BAD;
}
/** Off our lists and out of search. Logs stay in the diary of who made them, and undoing puts it back. */
export async function removeThing(id: string) {
  return idOk(id) ? edit("admin_remove_thing", { p_id: Number(id) }) : BAD;
}
/** Two things on a list that look alike and are not the same one. */
export async function keepApart(a: string, b: string) {
  return idOk(a) && idOk(b) ? edit("admin_keep_apart", { p_a: Number(a), p_b: Number(b) }) : BAD;
}
/** What can't be done is said, and doesn't hold up the rest. */
async function saveMany(fn: string, args: Record<string, unknown>): Promise<Result> {
  const { data, error } = await (await createClient()).rpc(fn, args);
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : ERR };
  const { edits, failed } = data as { edits: string[]; failed: { i: number; error: string }[] };
  if (!edits.length) return { ok: false, error: failed[0] ? `${failed[0].error}.` : ERR };
  updateTag(CATALOGUE);
  revalidatePath("/", "layout");
  return { ok: true, edit: null, edits, note: failed.length ? `${failed.length} not saved: ${failed[0].error}` : undefined };
}
/** Saves many answers from the table of doubles at once. */
export async function settleDoubles(cases: Settled[]): Promise<Result> {
  const ids = (v: unknown) => Array.isArray(v) && v.every(idOk);
  if (!Array.isArray(cases) || !cases.length || !cases.every((c) => (c.into === null || idOk(c.into)) && (c.other === undefined || idOk(c.other)) && ids(c.from) && ids(c.remove) && ids(c.closed) && ids(c.pairs) && ids(c.reports))) return BAD;
  return saveMany("admin_settle_doubles", { p_cases: cases });
}
export async function undoEdits(edits: string[]): Promise<Result> {
  if (!edits.length || !edits.every(idOk)) return BAD;
  // Newest first, a few at a time, because taking a hundred merges back takes longer than one question may.
  const all = edits.map(Number).toSorted((a, b) => b - a);
  let r: Result = BAD;
  for (let i = 0; i < all.length; i += 10) {
    r = await edit("admin_undo_many", { p_edits: all.slice(i, i + 10) });
    if (!r.ok) break;
  }
  return r;
}
/** Saves many answers about names from files at once, in the same way. */
export async function settleNames(rows: NameAnswer[]): Promise<Result> {
  if (!Array.isArray(rows) || !rows.length || !rows.every((r) => idOk(r.list) && Array.isArray(r.things) && r.things.length > 0 && r.things.every(idOk) && (r.into === undefined || idOk(r.into)))) return BAD;
  return saveMany("admin_settle_names", { p_rows: rows });
}
/** Saves many answers people typed at once, in the same way. */
export async function settleAnswers(rows: AnswerRow[]): Promise<Result> {
  if (!Array.isArray(rows) || !rows.length || !rows.every((r) => idOk(r.entity) && [r.field, r.key, r.typed].every((x) => typeof x === "string"))) return BAD;
  return saveMany("admin_settle_answers", { p_rows: rows });
}
/** Looks some of the names that wait up on Wikidata, two at a time, because it is free for few questions. Gives all of them back as they are now; more: there are others to look up. */
export async function lookNamesUp(): Promise<{ names: NewName[]; more: boolean } | null> {
  if (!(await isAdmin())) return null;
  const todo = (await getNewNames()).filter((n) => !n.looked).slice(0, 8), found: { type: string; name: string; found: FoundName | null }[] = [];
  await Promise.all([0, 1].map(async (odd) => {
    for (const n of todo.filter((_, i) => i % 2 === odd)) {
      try { found.push({ type: n.type, name: n.name, found: await lookUp(n.name, n.type) }); } catch (e) { console.error(e); return; }
    }
  }));
  if (found.length) await (await createClient()).rpc("admin_note_looks", { p_rows: found });
  const names = await getNewNames();
  return { names, more: found.length > 0 && names.some((n) => !n.looked) };
}
/** One thing, for a row that somebody finds the other one for. */
export async function doubleThing(id: string): Promise<DoubleThing | null> {
  if (!idOk(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_double_thing", { p_id: Number(id) });
  return data as DoubleThing | null;
}
export async function newList(name: string, type: string, items: Item[]) {
  return edit("admin_new_list", { p_name: name, p_type: type, p_items: items });
}
export async function saveList(id: string, fields: Fields) {
  return idOk(id) ? edit("admin_save_list", { p_id: Number(id), p_fields: fields }) : BAD;
}
/** The same change on several lists. Each is an edit of its own, undone together. */
export async function saveLists(ids: string[], fields: Fields): Promise<Result> {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every(idOk)) return BAD;
  const edits: string[] = [], failed: string[] = [];
  for (const id of ids) {
    const r = await edit("admin_save_list", { p_id: Number(id), p_fields: fields });
    if (!r.ok) failed.push(r.error); else if (r.edit) edits.push(r.edit);
  }
  if (!edits.length && failed.length) return { ok: false, error: failed[0] };
  return { ok: true, edit: null, edits: edits.length ? edits : undefined, note: failed.length ? `${failed.length} not saved: ${failed[0]}` : undefined };
}
/** The lists under Popular in Explore, in order. */
export async function savePopular(ids: string[]) {
  return Array.isArray(ids) && ids.every(idOk) ? edit("admin_save_popular", { p_ids: ids.map(Number) }) : BAD;
}
/** The lists of a theme in the first minutes, in order. */
export async function saveStartLists(theme: number, ids: string[]) {
  return Number.isInteger(theme) && Array.isArray(ids) && ids.every(idOk) ? edit("admin_save_start_lists", { p_theme: theme, p_ids: ids.map(Number) }) : BAD;
}
export async function setLive(id: string, live: boolean) {
  return idOk(id) ? edit("admin_set_live", { p_id: Number(id), p_live: live }) : BAD;
}
/** reason: why not, for its maker to read. */
export async function reviewList(id: string, approve: boolean, reason: string | null = null) {
  return idOk(id) ? edit("admin_review_list", { p_id: Number(id), p_approve: approve, p_reason: reason }) : BAD;
}
/** A new thing we doubted: checked, or it stays on its list and out of search. */
export async function settleThing(id: string, ok: boolean) {
  return idOk(id) ? edit("admin_settle_thing", { p_id: Number(id), p_ok: ok }) : BAD;
}
/** A missing place that people added: on the list, left off with the reason they read, or one we have already. */
export async function settleMissing(list: string, things: string[], answer: "yes" | "no" | "have", into: string | null = null, reason: string | null = null) {
  if (!idOk(list) || !Array.isArray(things) || !things.length || things.length > 100 || !things.every(idOk) || !["yes", "no", "have"].includes(answer) || (into !== null && !idOk(into))) return BAD;
  return edit("admin_settle_missing", { p_list: Number(list), p_things: things.map(Number), p_answer: answer, p_into: into && Number(into), p_reason: reason });
}
export async function setOrgApproval(id: string, approved: boolean, note: string) {
  return idOk(id) ? edit("admin_org_approval", { p_id: Number(id), p_approved: approved, p_note: note }) : BAD;
}
export async function saveOrganisation(name: string, website: string) {
  return edit("admin_save_organisation", { p_name: name, p_website: website });
}
/** The edit it returns is the key of the new category. */
export async function newCategory(name: string, place: boolean) {
  return edit("admin_new_category", { p_name: name, p_place: place });
}
export async function saveCategory(key: string, fields: Partial<CategoryFields>) {
  return edit("admin_save_category", { p_key: key, p_fields: fields });
}
export async function mergeCategory(from: string, into: string) {
  return edit("admin_merge_category", { p_from: from, p_into: into });
}
export async function deleteDraft(id: string) {
  return idOk(id) ? edit("admin_delete_draft", { p_id: Number(id) }) : BAD;
}
export async function addToList(id: string, items: Item[]) {
  return idOk(id) ? edit("admin_list_add", { p_list: Number(id), p_items: items }) : BAD;
}
export async function removeFromList(id: string, entity: string) {
  return idOk(id) && idOk(entity) ? edit("admin_list_remove", { p_list: Number(id), p_entity: Number(entity) }) : BAD;
}
/** Moves a thing to a place in the order; null takes the order off the list. */
export async function moveOnList(id: string, entity: string, to: number | null) {
  if (!idOk(id) || !idOk(entity) || (to !== null && (!Number.isInteger(to) || to < 1))) return BAD;
  return edit("admin_list_move", { p_list: Number(id), p_entity: Number(entity), p_to: to });
}
export async function decide(id: string, accept: boolean, op: Op | null, reply: string) {
  return idOk(id) ? edit("admin_decide", { p_id: Number(id), p_accept: accept, p_op: op, p_reply: reply }) : BAD;
}
/** Answers edits that came in together: `accept` are used and the others not. All that changes is one edit, so one undo. */
export async function decideSet(set: string, accept: string[], fields: Fields, reply: string) {
  return idOk(set) && Array.isArray(accept) && accept.every(idOk) ? edit("admin_decide_set", { p_set: Number(set), p_accept: accept.map(Number), p_fields: fields, p_reply: reply }) : BAD;
}
/** Puts an answer among those to pick when logging. `answer` is the typed one this settles. */
export async function addChoice(entity: string, field: string, name: string, city: string, scope: ChoiceScope, answer: string | null) {
  return idOk(entity) ? edit("admin_add_choice", { p_entity: Number(entity), p_field: field, p_name: name, p_city: city, p_scope: scope, p_answer: answer }) : BAD;
}
export async function removeChoice(entity: string, choice: string) {
  return idOk(entity) && idOk(choice) ? edit("admin_remove_choice", { p_entity: Number(entity), p_choice: Number(choice) }) : BAD;
}
export async function undoEdit(editId: string | null, suggestionId?: string): Promise<Result> {
  if (editId !== null) {
    if (!idOk(editId)) return BAD;
    const r = await edit("admin_undo", { p_edit: Number(editId) });
    if (!r.ok) return r;
  }
  return suggestionId && idOk(suggestionId) ? edit("admin_reopen", { p_id: Number(suggestionId) }) : { ok: true, edit: null };
}

/** What changed on a list since it was last checked. Null when it did not load. */
export async function listChanges(id: string): Promise<ListChanges | null> {
  if (!idOk(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_list_changes", { p_id: Number(id) });
  return data as ListChanges | null;
}

export async function matchNames(names: string[], type: string | null): Promise<Match[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_match", { p_names: names.slice(0, 2000), p_type: type });
  return (data ?? []) as Match[];
}
export async function find(q: string, type: string | null): Promise<Ref[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_find", { p_q: q, p_type: type });
  return (data ?? []) as Ref[];
}
