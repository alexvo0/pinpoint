import "server-only";
import { followedName } from "@/lib/list-parts";
import type { createClient } from "@/lib/supabase/server";

export type Progress = { listId: string; slug: string; name: string; done: number; total: number };

/** Calls a list by what you follow of it: "McDonald's, Amsterdam" when that is all. */
export async function asFollowed(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, moved: Progress[]): Promise<Progress[]> {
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
