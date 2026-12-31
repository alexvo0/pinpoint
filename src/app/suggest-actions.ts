"use server";

import { createClient } from "@/lib/supabase/server";
import { branchName } from "@/lib/data";
import type { Same } from "@/lib/doubles";
import { thingDetails, type ThingDetails } from "@/lib/suggest-details";

const KINDS = new Set(["name", "place", "fact", "double", "missing", "not_here", "text", "category", "other", "report"]);
const id = (v?: string) => (v && /^\d{1,18}$/.test(v) ? Number(v) : null);

/** The details of a thing with what they say today, for "Suggest an edit". */
export async function loadDetails(entityId: string): Promise<ThingDetails | null> {
  const entity = id(entityId);
  return entity === null ? null : thingDetails(entity);
}

/** What somebody may mean with "it is on here twice": the same category, close by. Null when it did not load. */
export async function maybeSame(entityId: string): Promise<Same[] | null> {
  const entity = id(entityId);
  if (entity === null) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("maybe_same", { p_entity: entity });
  return error ? null : (data as (Same & { type: string; street: string | null })[]).map(({ type, street, ...s }) => ({ ...s, name: branchName(type, s.name, street) }));
}

/** Says that these are the same thing. Each one is a row in the back-end's table of doubles. */
export async function suggestDouble(entityId: string, others: string[], note: string): Promise<{ ok: boolean; error?: string }> {
  const entity = id(entityId), ids = Array.isArray(others) ? others.map((o) => id(String(o))) : [];
  if (entity === null || !ids.length || ids.includes(null)) return { ok: false, error: "That did not work." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("suggest_double", { p_entity: entity, p_others: ids, p_note: String(note) });
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : "That did not work. Try again." };
  return { ok: true };
}

/** Sends an edit someone suggests to the back-end. Nothing changes until it is accepted there. */
export async function suggestEdit(input: { kind: string; field?: string; entityId?: string; listId?: string; value: string; note: string }): Promise<{ ok: boolean; error?: string }> {
  const entity = id(input.entityId), list = id(input.listId);
  if (!KINDS.has(input.kind) || (entity === null && list === null)) return { ok: false, error: "That did not work." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("suggest", {
    p_kind: input.kind, p_entity: entity, p_list: list, p_value: String(input.value), p_note: String(input.note), p_field: input.field ? String(input.field) : null,
  });
  // P0001 is a message written for people; anything else is not.
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : "That did not work. Try again." };
  return { ok: true };
}

/** Several details of one thing in one go. They stay together, for who sent them and in the back-end. */
export async function suggestEdits(entityId: string, edits: { kind: string; field?: string; value: string }[], note: string): Promise<{ ok: boolean; error?: string }> {
  const entity = id(entityId);
  if (entity === null || !Array.isArray(edits) || !edits.length || edits.length > 30) return { ok: false, error: "That did not work." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("suggest_many", {
    p_entity: entity, p_note: String(note), p_edits: edits.map((e) => ({ kind: String(e.kind), field: e.field ? String(e.field) : null, value: String(e.value) })),
  });
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : "That did not work. Try again." };
  return { ok: true };
}
