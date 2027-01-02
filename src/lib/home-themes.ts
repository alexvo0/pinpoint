/** A theme as Home knows it. shown: your own choice; null when it follows from your lists. */
export type HomeTheme = { id: number; key: string; name: string; shown: boolean | null };
/** How themes show on Home, chosen under Arrange. Not chosen (null): without headings, because the pills above them, and on a phone the menu of the title, do that already (Alex, 2 Jan 2027). `open`: the folded themes that are open, by key ("" is No theme, "other-lists" the lists at the bottom). */
export type ThemesAs = "headings" | "folded" | "none";
export type HomeLayout = { themes: ThemesAs | null; open: string[] };
/** From how many lists on Home somebody can choose a theme above them. Fewer fit on a screen. */
export const THEMES_FROM = 9;
export const themesAs = (layout: HomeLayout): ThemesAs => layout.themes ?? "none";
type Listed = { id: string; themes: number[] };
export type ThemeGroup = { theme: HomeTheme | null; ids: string[] };

/**
 * Every list under one theme, in as few themes as possible: race tracks are Sports and Cars, but beside your stadiums they
 * only make Sports. Themes you added yourself go first, those you took off are never used. Groups stand in the order of
 * your lists; what has no theme comes last. Themes you added without a list in them come after the others, empty.
 */
export function groupByTheme(lists: Listed[], themes: HomeTheme[]): ThemeGroup[] {
  const under = new Map<string, HomeTheme>();
  for (const some of [themes.filter((t) => t.shown), themes.filter((t) => t.shown === null)]) {
    for (;;) {
      let best: HomeTheme | null = null, most = 0;
      for (const t of some) {
        const n = lists.filter((l) => !under.has(l.id) && l.themes.includes(t.id)).length;
        if (n > most) { best = t; most = n; }
      }
      if (!best) break;
      for (const l of lists) if (!under.has(l.id) && l.themes.includes(best.id)) under.set(l.id, best);
    }
  }
  const groups = new Map<number, ThemeGroup>(), rest: ThemeGroup = { theme: null, ids: [] };
  for (const l of lists) {
    const t = under.get(l.id);
    if (!t) rest.ids.push(l.id);
    else if (groups.has(t.id)) groups.get(t.id)!.ids.push(l.id);
    else groups.set(t.id, { theme: t, ids: [l.id] });
  }
  for (const t of themes) if (t.shown && !groups.has(t.id)) groups.set(t.id, { theme: t, ids: [] });
  return [...groups.values(), ...(rest.ids.length ? [rest] : [])];
}

/** The lists with these ids in a new order. The rest keep their places: the lists of another theme, and those under Other lists. */
export function inOrder<T extends { id: string }>(lists: T[], ids: string[]): T[] {
  const by = new Map(lists.map((l) => [l.id, l])), moved = new Set(ids), next = ids.values();
  return lists.map((l) => (moved.has(l.id) ? by.get(next.next().value!)! : l));
}
