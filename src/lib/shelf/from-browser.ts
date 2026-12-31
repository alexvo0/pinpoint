import { createClient } from "@/lib/supabase/client";

type Args = { p_list_id: number } & Record<string, unknown>;

/** A question about a list from the browser: straight to the database, or by way of our server when its things are mostly in files. */
export async function askList(filed: boolean, fn: "my_list_map" | "list_map_view" | "my_list_things" | "my_list_page", args: Args): Promise<unknown> {
  if (filed) {
    const res = await fetch(`/places/of-list/${fn}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(args) });
    if (!res.ok) throw new Error(`${fn}: ${res.status}`);
    return res.json();
  }
  const { data, error } = await createClient().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}
