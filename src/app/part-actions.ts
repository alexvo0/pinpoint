"use server";

import { partItems, type PartItem } from "@/lib/list-parts";
import { createClient } from "@/lib/supabase/server";

const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

/** The countries of a continent on a list, or the cities of a country. Null when it didn't load. */
export async function partsBelow(listId: string, part: string, kind: string): Promise<PartItem[] | null> {
  if (!idOk(listId) || !idOk(part)) return null;
  const db = await createClient(), list = Number(listId), id = Number(part);
  const { data, error } = kind === "continent"
    ? await db.rpc("list_country_parts", { p_list_id: list, p_continent: id }) : await db.rpc("list_city_parts", { p_list_id: list, p_country: id });
  return error ? null : partItems(data, kind === "continent" ? "country" : "city");
}

/** The parts of a list with this name. Null when it didn't load. */
export async function findParts(listId: string, q: string): Promise<PartItem[] | null> {
  if (!idOk(listId) || typeof q !== "string") return null;
  const { data, error } = await (await createClient()).rpc("list_find_parts", { p_list: Number(listId), p_q: q.trim().slice(0, 60) });
  return error ? null : partItems(data);
}
