import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { publicClient } from "@/lib/supabase/public";
import type { CategoryRow } from "@/lib/categories";

/** Every category's name, plural, icon, colour and word beside a count. The same for everybody, so cached until the back-end changes one. */
export async function getCategoryRows(): Promise<CategoryRow[]> {
  "use cache";
  cacheTag("categories");
  try {
    const { data, error } = await publicClient()
      .from("entity_types").select("key,name,plural,icon,hue,counted,heading,used_for").is("merged_into_id", null).order("key").abortSignal(AbortSignal.timeout(5000));
    if (error) throw new Error(error.message);
    cacheLife("days");
    return data as CategoryRow[];
  } catch {
    // The app knows the names it started with; try again soon.
    cacheLife("minutes");
    return [];
  }
}
