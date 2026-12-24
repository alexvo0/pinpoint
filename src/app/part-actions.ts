"use server";

import { partItems, type PartItem } from "@/lib/list-parts";
import { createClient } from "@/lib/supabase/server";

const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

/** The countries of a continent on a list, the states or else the cities of a country, or the cities of a state. Null when it didn't load. */
export async function partsBelow(listId: string, part: string, kind: string): Promise<PartItem[] | null> {
  if (!idOk(listId) || !idOk(part)) return null;
  const db = await createClient(), list = Number(listId), id = Number(part);
  if (kind === "continent") {
    const { data, error } = await db.rpc("list_country_parts", { p_list_id: list, p_continent: id });
    return error ? null : partItems(data, "country");
  }
  if (kind === "country") {
    // Only the United States has states among its parts.
    const { data, error } = await db.rpc("list_state_parts", { p_list_id: list, p_country: id });
    if (error) return null;
    if (data?.length) return partItems(data, "state");
  }
  const { data, error } = await db.rpc("list_city_parts", { p_list_id: list, p_country: id });
  return error ? null : partItems(data, "city");
}

/** The parts of a list with this name. Null when it didn't load. */
export async function findParts(listId: string, q: string): Promise<PartItem[] | null> {
  if (!idOk(listId) || typeof q !== "string") return null;
  const { data, error } = await (await createClient()).rpc("list_find_parts", { p_list: Number(listId), p_q: q.trim().slice(0, 60) });
  return error ? null : partItems(data);
}
