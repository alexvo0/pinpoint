import "server-only";
import type { ListLook } from "@/lib/categories";
import { getNearCity, type City } from "@/lib/nearby";
import { readExplore, readTypes, shared, sharedExplore, sharedTypes } from "@/lib/shared";
import { createClient } from "@/lib/supabase/server";

export type StartTheme = { id: number; key: string; name: string; /** Its lists by id, in the order to offer them. */ lists: string[] };
/** category: the one it shows under (McDonald's under Restaurants). */
export type StartList = { id: string; name: string; slug: string; categoryKey: string | null; category: string | null; look: ListLook; total: number; word: string | null; catalogue: boolean; themes: number[]; /** Themes where the back-end gave it a place in the order. */ placed: number[]; /** A few of its types (Icons, Star Wars), to follow only those. Never of a catalogue: that is followed whole. */ types: { id: string; name: string }[] };

/** The order of the round icons on the first screen, the last ones behind "3 more themes". A new theme comes at the end. */
const THEMES = ["travel", "sports", "food", "films", "music", "culture", "books", "games", "nature", "cars", "transport"];
const themeAt = (key: string) => { const i = THEMES.indexOf(key); return i < 0 ? THEMES.length : i; };

/** Pinpoint's own lists and the themes that hold them, in the order the back-end gave them per theme (Alex, 30 Dec 2026), never by
 *  followers alone: what stands on top is followed most. Lists about the city you are in come before the rest, those about another
 *  city after it. Only the order differs per person: a list chosen before signing in must still be here when the connection says
 *  another city afterwards. */
export async function getStart(): Promise<{ themes: StartTheme[]; lists: StartList[]; /** Where they seem to be. */ city: City | null }> {
  const [base, types, city] = await Promise.all([
    shared(sharedExplore, async () => readExplore(await createClient())),
    // Without them a list can only be followed whole.
    shared(sharedTypes, async () => readTypes(await createClient())).catch(() => ({} as Record<string, StartList["types"]>)),
    getNearCity(),
  ]);
  const near = (id: number | null) => (!id ? 1 : String(id) === city?.id ? 0 : 2);
  const offered = base.lists.filter((l) => l.rec.is_official && l.total > 0 && !l.quiet);
  const themes = base.themes.map((t) => {
    const order = new Map((base.start[t.id] ?? []).map((id, i) => [id, i])), at = (l: (typeof offered)[number]) => order.get(String(l.rec.id)) ?? order.size;
    // A list nobody gave a place comes after the others: the big ones first, then what people follow.
    const lists = offered.filter((l) => base.under[l.rec.id]?.includes(t.id))
      .sort((a, b) => near(a.rec.city_id) - near(b.rec.city_id) || at(a) - at(b) || Number(!!a.partOf) - Number(!!b.partOf) || b.followers - a.followers);
    return { id: t.id, key: t.key, name: t.name, lists: lists.map((l) => String(l.rec.id)) };
  }).filter((t) => t.lists.length > 0).sort((a, b) => themeAt(a.key) - themeAt(b.key));
  const lists = offered.map(({ rec, total, catalogue }) => {
    const type = rec.catalogues?.entity_types ?? null, id = String(rec.id), under = base.under[rec.id] ?? [];
    return {
      id, name: rec.name, slug: rec.slug, categoryKey: type?.key ?? null, category: type?.under?.key ?? type?.key ?? null, look: { icon: rec.icon, hue: rec.hue }, total, word: rec.tick_word, catalogue, themes: under,
      // One about your own city has a place of its own: on top.
      placed: under.filter((t) => near(rec.city_id) === 0 || base.start[t]?.includes(id)), types: catalogue ? [] : types[rec.id] ?? [],
    };
  });
  return { themes, lists, city: city && { id: city.id, name: city.name } };
}
