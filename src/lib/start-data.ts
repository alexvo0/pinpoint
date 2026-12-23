import "server-only";
import type { ListLook } from "@/lib/categories";
import { readExplore, shared, sharedExplore } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

export type StartTheme = { id: number; key: string; name: string };
/** category: the one it shows under (McDonald's under Restaurants). */
export type StartList = { id: string; name: string; slug: string; categoryKey: string | null; category: string | null; look: ListLook; total: number; themes: number[] };

/** Pinpoint's own lists and the themes that hold them, most followed first. The same for everybody. */
export async function getStart(): Promise<{ themes: StartTheme[]; lists: StartList[] }> {
  const base = await shared(sharedExplore, async () => readExplore(await createClient()));
  const lists = base.lists.filter((l) => l.rec.is_official && l.total > 0).sort((a, b) => b.followers - a.followers).map(({ rec, total }) => {
    const type = rec.catalogues?.entity_types ?? null;
    return {
      id: String(rec.id), name: rec.name, slug: rec.slug, categoryKey: type?.key ?? null, category: type?.under?.key ?? type?.key ?? null,
      look: { icon: rec.icon, hue: rec.hue }, total, themes: base.under[rec.id] ?? [],
    };
  });
  const used = new Set(lists.flatMap((l) => l.themes));
  return { themes: base.themes.filter((t) => used.has(t.id)).map(({ id, key, name }) => ({ id, key, name })), lists };
}
