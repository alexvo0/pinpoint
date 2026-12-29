import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { publicClient } from "@/lib/supabase/public";
import type { CategoryRow } from "@/lib/categories";

/** Every category's name, plural, icon, colour and word beside a count. The same for everybody, so cached until the back-end changes one. In the memory of this server, because every page starts with it; a new server takes them from the cache all servers share, not from the database. */
export async function getCategoryRows(): Promise<CategoryRow[]> {
  "use cache";
  cacheTag("categories");
  try {
    const rows = await sharedCategoryRows();
    cacheLife("days");
    return rows;
  } catch {
    // The app knows the names it started with; try again soon.
    cacheLife("minutes");
    return [];
  }
}
async function sharedCategoryRows(): Promise<CategoryRow[]> {
  "use cache: remote";
  cacheTag("categories");
  cacheLife("days");
  const { data, error } = await publicClient()
    .from("entity_types").select("key,name,plural,icon,hue,counted,heading,used_for").is("merged_into_id", null).order("key").abortSignal(AbortSignal.timeout(5000));
  if (error) throw new Error(error.message);
  return data as CategoryRow[];
}
