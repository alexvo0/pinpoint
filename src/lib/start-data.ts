import "server-only";
import type { ListLook } from "@/lib/categories";
import { getNearCity, type City } from "@/lib/nearby";
import { readExplore, readTypes, shared, sharedExplore, sharedTypes } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

export type StartTheme = { id: number; key: string; name: string };
/** category: the one it shows under (McDonald's under Restaurants). */
export type StartList = { id: string; name: string; slug: string; categoryKey: string | null; category: string | null; look: ListLook; total: number; catalogue: boolean; themes: number[]; /** A few of its types (Icons, Star Wars), to follow only those. Never of a catalogue: that is followed whole. */ types: { id: string; name: string }[] };

/** More lists of one category than this is no choice any more; the rest is in Explore. */
const PER_CATEGORY = 60;

/** Pinpoint's own lists and the themes that hold them, most followed first. Lists about the city you are in come before
 *  the rest, those about another city after it. Only the order differs per person: a list chosen
 *  before signing in must still be here when the connection says another city afterwards. */
export async function getStart(): Promise<{ themes: StartTheme[]; lists: StartList[]; /** Where they seem to be. */ city: City | null }> {
  const [base, types, city] = await Promise.all([
    shared(sharedExplore, async () => readExplore(await createClient())),
    // Without them a list can only be followed whole.
    shared(sharedTypes, async () => readTypes(await createClient())).catch(() => ({} as Record<string, StartList["types"]>)),
    getNearCity(),
  ]);
  const rank = (id: number | null) => (!id ? 1 : String(id) === city?.id ? 0 : 2);
  const seen = new Map<string, number>();
  const offered = base.lists.filter((l) => l.rec.is_official && l.total > 0 && !l.quiet).sort((a, b) => b.followers - a.followers).filter(({ rec }) => {
    const key = rec.catalogues?.entity_types?.key ?? "", n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n <= PER_CATEGORY || rank(rec.city_id) === 0;
  });
  const lists = offered.sort((a, b) => rank(a.rec.city_id) - rank(b.rec.city_id) || b.followers - a.followers).map(({ rec, total, catalogue }) => {
    const type = rec.catalogues?.entity_types ?? null;
    return {
      id: String(rec.id), name: rec.name, slug: rec.slug, categoryKey: type?.key ?? null, category: type?.under?.key ?? type?.key ?? null,
      look: { icon: rec.icon, hue: rec.hue }, total, catalogue, themes: base.under[rec.id] ?? [], types: catalogue ? [] : types[rec.id] ?? [],
    };
  });
  const used = new Set(lists.flatMap((l) => l.themes));
  return { themes: base.themes.filter((t) => used.has(t.id)).map(({ id, key, name }) => ({ id, key, name })), lists, city: city && { id: city.id, name: city.name } };
}
