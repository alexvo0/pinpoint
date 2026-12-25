import "server-only";
import { followedName } from "@/lib/list-parts";
import type { createClient } from "@/lib/supabase/server";

export type Progress = { listId: string; slug: string; name: string; done: number; total: number };

/** Calls a list by what you follow of it: "McDonald's, Amsterdam" or "Ferrari cars" when that is all. */
export async function asFollowed(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, moved: Progress[]): Promise<Progress[]> {
  if (!moved.length) return moved;
  const ids = moved.map((l) => Number(l.listId));
  const [{ data: inParts }, { data: chosen }] = await Promise.all([
    supabase.from("list_follows").select("list_id").eq("user_id", userId).eq("whole", false).in("list_id", ids),
    supabase.rpc("my_chosen_parts", { p_lists: ids }),
  ]);
  const only = new Set(((inParts ?? []) as { list_id: number }[]).map((f) => String(f.list_id)));
  const parts = (chosen ?? []) as { list_id: number; name: string; own: string | null }[];
  return moved.map((l) => (only.has(l.listId) ? { ...l, name: followedName(l.name, parts.filter((p) => String(p.list_id) === l.listId)) } : l));
}
