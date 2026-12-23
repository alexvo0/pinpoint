"use server";

import type { ReactNode } from "react";
import { getList } from "@/lib/data";
import { StillMap } from "@/components/list-map";

/** A look inside a list from Explore: its map and the first few names. */
export async function peekList(slug: string): Promise<{ map: ReactNode; names: string[]; more: number; text: string | null } | null> {
  if (typeof slug !== "string" || slug.length > 120) return null;
  const list = await getList(slug);
  if (!list || list.failed) return null;
  const names = list.rows.slice(0, list.map ? 4 : 8).map((r) => r.name);
  return { map: list.map ? <StillMap map={list.map} label={list.name} /> : null, names, more: list.total - names.length, text: list.description };
}
