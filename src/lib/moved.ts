import "server-only";
import { getTotalRules } from "@/lib/data";
import { followedName } from "@/lib/list-parts";
import { isFinished, type TotalRule } from "@/lib/total";
import type { createClient } from "@/lib/supabase/server";

export type Progress = { listId: string; slug: string; name: string; done: number; total: number; /** When it shows a total; missing when that could not be read. */ rule?: TotalRule; /** For the word beside a number on its own. */ categoryKey?: string | null };

/** The list this log finished, if any. */
export const finishedBy = (moved: Progress[]): string | null => moved.find((l) => isFinished(l, l.rule ?? { list: null, mine: null, made: false }))?.slug ?? null;

/** Calls a list by what you follow of it, "McDonald's, Amsterdam" or "Ferrari cars" when that is all, and says when it shows a total. */
export async function asFollowed(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, moved: Progress[]): Promise<Progress[]> {
  if (!moved.length) return moved;
  const ids = moved.map((l) => Number(l.listId));
  const [{ data: inParts }, { data: chosen }, { data: recs }, ruleOf] = await Promise.all([
    supabase.from("list_follows").select("list_id").eq("user_id", userId).eq("whole", false).in("list_id", ids),
    supabase.rpc("my_chosen_parts", { p_lists: ids }),
    supabase.from("lists").select("id,show_total,owner_id,catalogues(entity_types(key))").in("id", ids),
    getTotalRules(),
  ]);
  const only = new Set(((inParts ?? []) as { list_id: number }[]).map((f) => String(f.list_id)));
  const parts = (chosen ?? []) as { list_id: number; name: string; own: string | null }[];
  type Rec = { id: number; show_total: boolean | null; owner_id: string | null; catalogues: { entity_types: { key: string } | null } | null };
  const by = new Map(((recs ?? []) as unknown as Rec[]).map((r) => [String(r.id), r]));
  return moved.map((l) => {
    const r = by.get(l.listId);
    return {
      ...l, ...(r && { rule: ruleOf(r), categoryKey: r.catalogues?.entity_types?.key ?? null }),
      ...(only.has(l.listId) && { name: followedName(l.name, parts.filter((p) => String(p.list_id) === l.listId)) }),
    };
  });
}
