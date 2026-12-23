"use server";

import { createClient } from "@/lib/supabase/server";
import { thingDetails, type ThingDetails } from "@/lib/suggest-details";

const KINDS = new Set(["name", "place", "fact", "double", "missing", "not_here", "text", "category", "other", "report"]);
const id = (v?: string) => (v && /^\d{1,18}$/.test(v) ? Number(v) : null);

/** The details of a thing with what they say today, for "Suggest an edit". */
export async function loadDetails(entityId: string): Promise<ThingDetails | null> {
  const entity = id(entityId);
  return entity === null ? null : thingDetails(entity);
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
