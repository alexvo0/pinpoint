/**
 * Finds lists by what they are about: "movies" is Best Picture winners, "formula 1" is F1 circuits. Runs over the lists
 * the app already keeps in its shared cache, on the server and while somebody types, so it asks the database nothing.
 * The words come from the back-end: per category (entity_types.words) and per list (lists.words), with commas.
 */
export type Wordy = {
  id: string; name: string; /** Category, and the one it shows under. */ keys: string[]; themes: string[];
  /** Words of its own. */ words: string | null; /** The city the whole list is about. */ cityId: string | null;
  /** Set for a part of a list ("Ferrari" of Cars): only found by its own name, so "cars" doesn't give every make. */ part?: string; /** What else that part is called ("Three Valleys"), with commas. */ also?: string | null;
};
export type Indexed<T extends Wordy> = { l: T; name: string; /** The words of which one has to be typed. */ must: Set<string> | null; words: [phrase: string, weight: number, /** Says what the list is about, so more than its name. */ about: boolean][] };

export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’']/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** "Museums" and "museum" are one word, and so are "movies" and "movie". */
const one = (w: string) => (w.length < 4 || /(ss|us|is)$/.test(w) ? w : w.replace(/ies?$/, "y").replace(/(ch|sh|x)es$/, "$1").replace(/s$/, ""));
export const fold = (s: string) => plain(s).split(" ").map(one).join(" ");
/** Words that say nothing about which list. */
export const SMALL = new Set("a all an and around at best by do for from i in is list me my near nearby of on see the to top visit visited what where with".split(" "));
const NAME = 6, WHOLE_NAME = 8, OWN = 7, CATEGORY = 4, THEME = 2;

export function indexLists<T extends Wordy>(lists: T[], byCategory: Record<string, string>): Indexed<T>[] {
  return lists.map((l) => {
    const name = fold(l.name), w = new Map<string, [number, boolean]>();
    const add = (p: string, n: number) => { const k = fold(p); if (k && !SMALL.has(k)) w.set(k, [Math.max(w.get(k)?.[0] ?? 0, n), !!w.get(k)?.[1] || n === OWN || n === CATEGORY]); };
    name.split(" ").forEach((x) => add(x, NAME));
    add(name, WHOLE_NAME);
    l.words?.split(",").forEach((p) => add(p, OWN));
    for (const k of l.keys) byCategory[k]?.split(",").forEach((p) => add(p, CATEGORY));
    l.themes.forEach((t) => add(t, THEME));
    // Longest first: "things to do" before "do".
    const must = l.part ? new Set([name, fold(l.part), ...(l.also?.split(",").map(fold) ?? []), ...fold(l.part).split(" ").filter((x) => !SMALL.has(x))]) : null;
    return { l, name, must, words: [...w].map(([p, [n, a]]) => [p, n, a] as [string, number, boolean]).sort((a, b) => b[0].length - a[0].length) };
  });
}

/** One letter wrong, missing, too many or swapped. Long words may have two (`most`). */
export function close(a: string, b: string, most = 2): boolean {
  const max = Math.min(a.length, b.length) >= 8 ? most : 1;
  if (a.length < 5 || Math.abs(a.length - b.length) > max || a[0] !== b[0]) return false;
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1);
    }
    two = one; one = row;
  }
  return one[b.length] <= max;
}

export type Found<T> = { l: T; /** Every word was typed whole: this is what they mean. The last one may otherwise be half typed. */ whole: boolean };

/**
 * Best first. Every word typed has to belong to the list. `loose` is for when nothing else is found: it takes
 * words with a typing mistake, and is content with some of the words when they say what the list is about ("european capitals").
 * `mistakes` off leaves out the first half: for the name somebody gives a list of their own, where "places" are no planes.
 */
export function findLists<T extends Wordy>(index: Indexed<T>[], q: string, { cityId = null, loose = false, mistakes = loose }: { cityId?: string | null; loose?: boolean; mistakes?: boolean } = {}): Found<T>[] {
  const typed = plain(q), s = fold(q);
  if (typed.length < 2) return [];
  const here = /\b(near me|nearby|around me)\b/.test(typed);
  const out: (Found<T> & { score: number; away: boolean })[] = [];
  for (const { l, name, words, must } of index) {
    let rest = ` ${s} `, score = 0, hit = false, whole = true, about = false, itself = !must;
    for (const [p, n, a] of words) if (rest.includes(` ${p} `)) { rest = rest.replace(` ${p} `, "  "); score += n; hit = true; about ||= a; itself ||= must!.has(p); }
    let left = rest.split(/\s+/).filter((t) => t && !SMALL.has(t));
    const last = left.at(-1);
    // Half a word: "muse", "museu".
    if (last && s.endsWith(last)) {
      const best = words.reduce((m, [p, n]) => (n > m && p.startsWith(last) ? n : m), 0);
      if (best) { score += best * 0.8; hit = true; whole = false; left = left.slice(0, -1); itself ||= [...must!].some((p) => p.startsWith(last)); }
    }
    if (mistakes && left.length) left = left.filter((t) => {
      const near = words.filter(([p]) => p.split(" ").some((x) => close(t, x)));
      if (near.length) { score += Math.max(...near.map((x) => x[1])) * 0.5; hit = true; whole = false; about ||= near.some((x) => x[2]); itself ||= near.some((x) => must!.has(x[0])); }
      return !near.length;
    });
    if (!hit || !itself || (left.length && !(loose && about))) continue;
    if (left.length) { whole = false; score /= 1 + left.length; }
    if (here && l.cityId && l.cityId === cityId) score += 3;
    if (name === s) score += 10; else if (name.startsWith(s)) score += 4;
    out.push({ l, whole, score, away: !!l.cityId && l.cityId !== cityId });
  }
  // Lists about another city come last among equals, then the shorter name.
  return out.sort((a, b) => b.score - a.score || Number(a.away) - Number(b.away) || a.l.name.length - b.l.name.length).map(({ l, whole }) => ({ l, whole }));
}
