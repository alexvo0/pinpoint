import "server-only";
import { getSearches, isAdmin } from "@/lib/admin";
import { headingOf } from "@/lib/categories";
import { getQuickLists, getSearchOrder } from "@/lib/data";
import { plain } from "@/lib/list-words";
import { partsShown, SUBJECTS, type Hit, type Sought } from "@/lib/search-order";

type Look = { icon: string | null; hue: string | null };
export type SearchRow = { id: string; name: string; why: string; categoryKey: string | null; look: Look; parts: { id: string; /** Set for a list with a name of its own: only that can go first. */ list: string | null; name: string; why: string }[]; /** How many more parts it has. */ more: number };
export type Watched = { words: string; id: string; want: string; now: string; right: boolean };

/** Why a list is found, in words. */
const whyOf = (h: Hit<Sought>, words: string) => {
  const key = h.l.under ?? h.l.categoryKey;
  return {
    whole: "Its name", name: "In its name", half: "Start of a word in its name", words: `Also found by “${words}”`, theme: "Its theme", hand: "Put first by hand",
    category: key ? `Category ${headingOf(key)}` : "Its category",
  }[h.why];
};

/** The page Search of the back-end: what a search gives now and why, and the searches we watch. Worked out by the same order as the app. */
export async function getSearchPage(q: string) {
  if (!(await isAdmin())) throw new Error("Not an admin");
  const words = plain(q), [all, quick, found] = await Promise.all([getSearches(), getQuickLists(), getSearchOrder(words)]);
  const rowOf = (g: (typeof found.first)[number], i: number): SearchRow => {
    const shown = partsShown(i, g.parts.length, g.meant);
    return {
      id: g.lead.id, name: g.lead.name, why: g.hit ? whyOf(g.hit, words) : "The bigger list", categoryKey: g.lead.categoryKey, look: g.lead.look, more: g.parts.length - shown,
      parts: g.parts.slice(0, shown).map((h) => ({ id: h.l.type ? `${h.l.type.listId}-${h.l.type.id}` : h.l.id, list: h.l.type ? null : h.l.id, name: h.l.name, why: whyOf(h, words) })),
    };
  };
  const watched: Watched[] = (await Promise.all(all.flatMap(({ words: w, rows }) => rows.filter((r) => r.says === "watch").map(async (r) => {
    const top = (await getSearchOrder(w)).first[0], parts = top ? top.parts.slice(0, partsShown(0, top.parts.length, top.meant)) : [];
    return { words: w, id: r.id, want: r.name, now: top?.lead.name ?? "Nothing", right: !!top && (top.lead.id === r.id || parts.some((h) => h.l.id === r.id)) };
  })))).sort((a, b) => Number(a.right) - Number(b.right) || a.words.localeCompare(b.words));
  const said = all.find((x) => x.words === words)?.rows ?? [];
  return {
    words, first: found.first.slice(0, SUBJECTS).map(rowOf), later: [...found.first.slice(SUBJECTS), ...found.later].slice(0, 8).map((g) => g.lead.name),
    top: said.find((r) => r.says === "first") ?? null, out: said.filter((r) => r.says === "not"), watch: said.find((r) => r.says === "watch") ?? null, watched,
    /** Every list of ours, to put one first that a search doesn't find. */
    lists: quick.lists.filter((l) => !l.type && !l.byPeople).map((l) => ({ id: l.id, name: l.name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
