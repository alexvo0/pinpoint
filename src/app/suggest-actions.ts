"use server";

import { createClient } from "@/lib/supabase/server";

const KINDS = new Set(["name", "place", "fact", "double", "missing", "not_here", "text", "category", "other"]);

/** Sends an edit someone suggests to the back-end. Nothing changes until it is accepted there. */
export async function suggestEdit(input: { kind: string; entityId?: string; listId?: string; value: string; note: string }): Promise<{ ok: boolean; error?: string }> {
  const id = (v?: string) => (v && /^\d{1,18}$/.test(v) ? Number(v) : null);
  const entity = id(input.entityId), list = id(input.listId);
  if (!KINDS.has(input.kind) || (entity === null && list === null)) return { ok: false, error: "That did not work." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("suggest", {
    p_kind: input.kind, p_entity: entity, p_list: list, p_value: String(input.value), p_note: String(input.note),
  });
  // P0001 is a message written for people; anything else is not.
  if (error) return { ok: false, error: error.code === "P0001" ? `${error.message}.` : "That did not work. Try again." };
  return { ok: true };
}
