import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { CategoryRow } from "@/lib/categories";

/** Every category's name, plural, icon and colour. The same for everybody, so cached until the back-end changes one. */
export async function getCategoryRows(): Promise<CategoryRow[]> {
  "use cache";
  cacheTag("categories");
  try {
    const { data, error } = await createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
      .from("entity_types").select("key,name,plural,icon,hue").is("merged_into_id", null).order("key").abortSignal(AbortSignal.timeout(5000));
    if (error) throw new Error(error.message);
    cacheLife("days");
    return data as CategoryRow[];
  } catch {
    // The app knows the names it started with; try again soon.
    cacheLife("minutes");
    return [];
  }
}
