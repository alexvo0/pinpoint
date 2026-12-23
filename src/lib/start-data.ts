import "server-only";
import type { ListLook } from "@/lib/categories";
import { getNearCity } from "@/lib/nearby";
import { readExplore, shared, sharedExplore } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

export type StartTheme = { id: number; key: string; name: string };
/** category: the one it shows under (McDonald's under Restaurants). */
export type StartList = { id: string; name: string; slug: string; categoryKey: string | null; category: string | null; look: ListLook; total: number; themes: number[] };

/** Pinpoint's own lists and the themes that hold them, most followed first. Lists about the city you are in come before
 *  the rest, those about another city after it. Only the order differs per person: a list chosen
 *  before signing in must still be here when the connection says another city afterwards. */
export async function getStart(): Promise<{ themes: StartTheme[]; lists: StartList[] }> {
  const [base, city] = await Promise.all([shared(sharedExplore, async () => readExplore(await createClient())), getNearCity()]);
  const rank = (id: number | null) => (!id ? 1 : String(id) === city?.id ? 0 : 2);
  const lists = base.lists.filter((l) => l.rec.is_official && l.total > 0).sort((a, b) => rank(a.rec.city_id) - rank(b.rec.city_id) || b.followers - a.followers).map(({ rec, total }) => {
    const type = rec.catalogues?.entity_types ?? null;
    return {
      id: String(rec.id), name: rec.name, slug: rec.slug, categoryKey: type?.key ?? null, category: type?.under?.key ?? type?.key ?? null,
      look: { icon: rec.icon, hue: rec.hue }, total, themes: base.under[rec.id] ?? [],
    };
  });
  const used = new Set(lists.flatMap((l) => l.themes));
  return { themes: base.themes.filter((t) => used.has(t.id)).map(({ id, key, name }) => ({ id, key, name })), lists };
}
