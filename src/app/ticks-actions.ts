"use server";

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const idOk = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v), keyOk = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);

/** Takes all your ticks off a list, or off the part of it that stands on screen as a list. The key brings them back, for thirty days. */
export async function ticksOff(key: string, list: string, part: string | null, fact: string | null): Promise<{ ok: boolean; n: number }> {
  if (!keyOk(key) || !idOk(list) || (part !== null && !idOk(part)) || (fact !== null && (typeof fact !== "string" || fact.length > 200))) return { ok: false, n: 0 };
  const { data, error } = await (await createClient()).rpc("my_list_ticks_off", { p_key: key, p_list: Number(list), p_part: part && Number(part), p_fact: fact });
  refresh();
  return { ok: !error, n: Number(data ?? 0) };
}

export async function ticksBack(key: string): Promise<{ ok: boolean; /** Too late, or back already. */ gone?: boolean }> {
  if (!keyOk(key)) return { ok: false };
  const { error } = await (await createClient()).rpc("my_list_ticks_back", { p_key: key });
  refresh();
  return { ok: !error, gone: error?.code === "P0001" };
}
