import type { Counts, HomeList } from "@/lib/data";
import type { ListLook } from "@/lib/categories";
import { groupByTheme, THEMES_FROM, type HomeLayout, type HomeTheme } from "@/lib/home-themes";
import { followedName, listHref } from "@/lib/list-parts";
import { isFinished } from "@/lib/total";

/** One of your lists in the left column of a computer. */
export type SideRow = { id: string; name: string; href: string; categoryKey: string | null; look: ListLook; done: number };

/** Your lists as Home has them: by theme, what is finished at the end, and nothing that is off Home. */
export function sideRows(all: HomeList[], themes: HomeTheme[], layout: HomeLayout, counts: Counts): SideRow[] {
  const lists = all.filter((l) => l.onHome);
  const inThemes = layout.themes === "none" || (layout.themes === null && lists.length >= THEMES_FROM) ? lists : groupByTheme(lists, themes).flatMap((g) => lists.filter((l) => g.ids.includes(l.id)));
  const over = (l: HomeList) => { const c = counts.get(l.id); return !!c && isFinished(c, l.rule); };
  return [...inThemes.filter((l) => !over(l)), ...inThemes.filter(over)].map((l) => ({
    id: l.id, name: followedName(l.name, l.parts), href: listHref(l.slug, l.parts?.length === 1 ? l.parts[0] : null), categoryKey: l.categoryKey, look: l.look, done: counts.get(l.id)?.done ?? 0,
  }));
}

/** What was there last on this device, so the column stands there at once. Gone when somebody signs out (src/components/waiting.tsx). */
const KEY = "side", EVENT = "pp-side";
export function keptSide(): SideRow[] {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "null") as { user: string; rows: SideRow[] } | null;
    return k && k.user === localStorage.getItem("me") ? k.rows : [];
  } catch { return []; }
}
export function keepSide(rows: SideRow[]) {
  try { const user = localStorage.getItem("me"); if (user) localStorage.setItem(KEY, JSON.stringify({ user, rows })); } catch { /* no room: then without */ }
  window.dispatchEvent(new CustomEvent<SideRow[]>(EVENT, { detail: rows }));
}
export function onSide(f: (rows: SideRow[]) => void) {
  const go = (e: Event) => f((e as CustomEvent<SideRow[]>).detail);
  window.addEventListener(EVENT, go);
  return () => window.removeEventListener(EVENT, go);
}
export function forgetSide() { try { localStorage.removeItem(KEY); } catch { /* nothing was kept then */ } }
