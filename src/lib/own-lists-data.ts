import "server-only";
import { createClient } from "@/lib/supabase/server";
import { EXTRA_DETAILS, type CategoryOption, type OwnList } from "@/lib/own-lists";

/** Rows on one page of the edit screen. */
export const OWN_PAGE = 200;

/** A list of the signed-in person, to change it. Null when it is somebody else's. */
export async function getOwnList(id: string, q: string | null, page: number): Promise<OwnList | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_own_list", { p_id: Number(id), p_q: q, p_limit: OWN_PAGE, p_offset: page * OWN_PAGE });
  if (error) throw new Error(`my_own_list: ${error.message}`);
  return data as OwnList | null;
}

/** Categories a list can have, with what logging asks there. Parts of World Heritage Sites count as World Heritage. */
export async function getCategoryOptions(): Promise<CategoryOption[]> {
  const supabase = await createClient();
  const [{ data }, { data: fields }, { data: defs }] = await Promise.all([
    supabase.from("entity_types").select("id,key,name,shown_under_id").is("merged_into_id", null).order("name"),
    supabase.from("entity_type_log_fields").select("entity_type_id,field_key,label_override").order("position"),
    supabase.from("log_field_defs").select("key,label"),
  ]);
  const rows = (data ?? []) as { id: number; key: string; name: string; shown_under_id: number | null }[];
  const label = new Map([...((defs ?? []) as { key: string; label: string }[]).map((d) => [d.key, d.label] as const), ...EXTRA_DETAILS.map((d) => [d.key, d.label] as const)]);
  const asks = (id: number) => ((fields ?? []) as { entity_type_id: number; field_key: string; label_override: string | null }[])
    // Every log has these two, so they say nothing about a category.
    .filter((f) => f.entity_type_id === id && f.field_key !== "status" && f.field_key !== "visibility")
    .map((f) => ({ key: f.field_key, label: f.label_override ?? label.get(f.field_key) ?? f.field_key }));
  return rows.filter((r) => r.key !== "whs_component" && r.key !== "continent")
    .map((r) => ({ key: r.key, name: r.name, under: rows.find((x) => x.id === r.shown_under_id)?.key ?? null, asks: asks(r.id) }));
}
