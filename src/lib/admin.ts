import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { AdminEntity, AdminList, AdminListRow, Double, Edit, Option, Queue, Ref } from "@/lib/admin-types";

/**
 * Whether the signed-in person may use the back-end. This only decides what to draw: every admin_*
 * database function checks it again, so a missed check here opens nothing.
 */
export const isAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return false;
  const { data } = await supabase.rpc("is_admin");
  return data === true;
});

async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export const PAGE = 100;
export const getQueue = cache(() => read<Queue>("admin_queue"));
export const getLists = (q: string | null, filter: string, page: number) =>
  read<{ total: number; rows: AdminListRow[] }>("admin_lists", { p_q: q, p_filter: filter, p_limit: PAGE, p_offset: page * PAGE });
export const getAdminList = (id: string, q: string | null, filter: string, page: number) =>
  read<AdminList | null>("admin_list", { p_id: Number(id), p_q: q, p_filter: filter, p_limit: PAGE, p_offset: page * PAGE });
export const getDoubles = (id: string) => read<Double[]>("admin_doubles", { p_list: Number(id) });
export const getAdminEntity = (id: string) => read<AdminEntity | null>("admin_entity", { p_id: Number(id) });
export const findThings = (q: string, type: string | null = null) => read<Ref[]>("admin_find", { p_q: q, p_type: type });
export const getHistory = (before: string | null) => read<Edit[]>("admin_history", { p_before: before ? Number(before) : null });

/** Categories a list or a new thing can have. */
export async function getCategories(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("entity_types").select("key,name").order("name");
  return (data ?? []) as Option[];
}
export async function getCountries(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("entities").select("natural_key,canonical_name").eq("source", "iso3166").order("canonical_name").limit(400);
  return ((data ?? []) as { natural_key: string; canonical_name: string }[]).map((c) => ({ key: c.natural_key, name: c.canonical_name }));
}
export async function getOrganisations(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("organisations").select("id,name").order("name").limit(1000);
  return ((data ?? []) as { id: number; name: string }[]).map((o) => ({ id: String(o.id), name: o.name }));
}
