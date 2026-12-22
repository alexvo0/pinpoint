import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { CategoryOption, OwnList } from "@/lib/own-lists";

/** Rows on one page of the edit screen. */
export const OWN_PAGE = 200;

/** A list of the signed-in person, to change it. Null when it is somebody else's. */
export async function getOwnList(id: string, q: string | null, page: number): Promise<OwnList | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_own_list", { p_id: Number(id), p_q: q, p_limit: OWN_PAGE, p_offset: page * OWN_PAGE });
  if (error) throw new Error(`my_own_list: ${error.message}`);
  return data as OwnList | null;
}

/** Categories a list can have. Parts of World Heritage Sites count as World Heritage. */
export async function getCategoryOptions(): Promise<CategoryOption[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("entity_types").select("id,key,name,shown_under_id").is("merged_into_id", null).order("name");
  const rows = (data ?? []) as { id: number; key: string; name: string; shown_under_id: number | null }[];
  return rows.filter((r) => r.key !== "whs_component" && r.key !== "continent")
    .map((r) => ({ key: r.key, name: r.name, under: rows.find((x) => x.id === r.shown_under_id)?.key ?? null }));
}
