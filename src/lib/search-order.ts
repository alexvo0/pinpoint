import { fold, plain, SMALL, type Wordy } from "./list-words.ts";

/**
 * Which lists a search shows, and in which order (Alex, 2 Jan 2027). The same answer while somebody types, after it, and on
 * the page Search of the back-end. It runs over the lists of the shared cache, so it asks the database nothing.
 * One row per subject: the bigger list always first, its parts below it. What you can read goes before what you can't: the
 * name, then the category, then hidden words. Between equals what people follow, then the order of the first minutes.
 */
export type Sought = Wordy & {
  /** Kind of what is on it, and the category it stands under. */ categoryKey: string | null; under: string | null; total: number;
  /** The bigger list it stands in, by id. */ partOf?: string | null; /** What it is called there ("World Cup"). */ short?: string | null;
  /** Set for a part by type: its list, and its own number. */ type?: { listId: string; id: string; can: boolean } | null;
  /** Its place in the first minutes, over all themes. */ start?: number | null; followers?: number; catalogue?: boolean; /** Only a badge. */ quiet?: boolean; /** Made by somebody, not by us. */ byPeople?: boolean;
};
/** Chosen in the back-end for one search: what goes first, and what doesn't belong there. By plain(). */
export type SearchRules = Record<string, { first?: string; not?: string[] }>;
type Word = { raw: string; f: string; tier: number };
export type Prepared<T extends Sought> = { l: T; names: Word[]; own: Word[] };
/** Why a list is found: its whole name; its name; its category; half a word of its name; words it is also found by; a theme; or put there by hand. */
export type Why = "whole" | "name" | "category" | "half" | "words" | "theme" | "hand";
type Fit = { tier: number; exact: boolean; named: boolean; why: Why };
export type Hit<T> = Fit & { l: T };
export type Group<T> = {
  lead: T; /** Null when only a part of it was found. */ hit: Hit<T> | null; parts: Hit<T>[];
  /** How many of those parts say more about the search than the list itself does: they show, also when the rest is folded. */ meant: number;
};

/** What ten people or more follow is popular; under that it says nothing. */
const REAL = 10;
const keyOf = (l: Sought) => (l.type ? `${l.type.listId}-${l.type.id}` : l.id);
const bigger = (l: Sought) => l.type?.listId ?? l.partOf ?? null;

export function prepare<T extends Sought>(lists: T[], words: Record<string, string>): Prepared<T>[] {
  // The words of a kind that several categories share ("venue") say little about one of them.
  const unders = new Map<string, Set<string>>();
  for (const l of lists) if (!l.type && l.categoryKey) unders.set(l.categoryKey, (unders.get(l.categoryKey) ?? new Set()).add(l.under ?? l.categoryKey));
  const shared = (l: T, k: string) => k === l.categoryKey && !!l.under && l.under !== k && (unders.get(k)?.size ?? 0) > 1;
  const word = (tier: number) => (s: string): Word => ({ raw: plain(s), f: fold(s), tier });
  const split = (s?: string | null) => s?.split(",") ?? [];
  // A cut of a list that is a part itself is one step too deep, and one called like its list says nothing new.
  const deep = new Set(lists.filter((l) => !l.type && l.partOf).map((l) => l.id)), called = new Map(lists.filter((l) => !l.type).map((l) => [l.id, fold(l.name)]));
  return lists.filter((l) => !l.type || (!deep.has(l.type.listId) && called.get(l.type.listId) !== fold(l.name))).map((l) => ({
    l, names: [l.name, l.short ?? "", ...split(l.also)].filter(Boolean).map(word(4)),
    own: (l.type ? [word(4)(l.part ?? ""), ...split(l.words).slice(1, 2).map(word(0))] : [
      ...split(l.words).map(word(3)),
      ...l.keys.flatMap((k) => split(words[k]).map(word(shared(l, k) ? 1 : k === (l.under ?? l.categoryKey) ? 4 : 3))),
      ...l.themes.map(word(2)),
    ]).filter((x) => x.f),
  }));
}

/** How well one list fits. Every word typed has to belong to it; the last one may be half typed. */
function fit<T extends Sought>({ l, names, own }: Prepared<T>, raw: string, s: string): Fit | null {
  if (names.some((n) => n.f === s || n.raw === raw || n.f === `the ${s}`)) return { tier: 5, exact: true, named: true, why: "whole" };
  if (!l.type && l.themes.some((t) => fold(t) === s) && !names.some((n) => n.f.split(" ").includes(s))) return { tier: 3, exact: false, named: false, why: "theme" };
  let left = ` ${s} `, tier = 5, hit = false, named = true, why: Why = "name";
  const take = (f: string, t: number, isName = false) => {
    if (!left.includes(` ${f} `)) return;
    left = left.replace(` ${f} `, "  "); hit = true;
    if (!isName) named = false;
    if (t < tier || (t === tier && !isName)) { tier = t; why = isName ? "name" : t >= 4 ? "category" : t === 2 ? "theme" : "words"; }
  };
  for (const o of [...own].sort((a, b) => b.f.length - a.f.length)) if (o.f.includes(" ")) take(o.f, o.tier || 4);
  for (const w of new Set(names.flatMap((n) => n.f.split(" ")))) if (!SMALL.has(w)) take(w, 4, true);
  for (const o of [...own].sort((a, b) => b.tier - a.tier)) if (!SMALL.has(o.f)) take(o.f, o.tier || 4);
  const rest = left.split(/\s+/).filter((t) => t && !SMALL.has(t));
  if (rest.length > 1 || (rest.length && !s.endsWith(rest[0]))) return null;
  if (rest.length) {
    // Half a word, as it was typed: "cars" is not the start of "carnival".
    const last = raw.split(" ").at(-1)!;
    if (names.some((n) => n.raw.split(" ").some((w) => w.startsWith(last)))) { if (tier > 2.5) { tier = 2.5; why = "half"; } } else {
      const o = own.filter((x) => x.tier && x.raw.startsWith(last)).sort((a, b) => b.tier - a.tier)[0];
      if (!o) return null;
      named = false; tier = Math.min(tier, o.tier >= 3 ? 1.5 : 1); why = "words";
    }
    hit = true;
  }
  // "Ferrari cars" is never found by "cars" alone.
  if (l.type) {
    const list = new Set(fold(l.words?.split(",")[1] ?? "").split(" "));
    const its = names.flatMap((n) => [...n.f.split(" "), ...n.raw.split(" ")]);
    if (!s.split(" ").some((t) => !SMALL.has(t) && !list.has(t) && its.some((w) => w.startsWith(t)))) return null;
  }
  return hit ? { tier, exact: false, named, why } : null;
}

/** first: what shows. later: what fits badly, and what is about a city you are not in and didn't name; behind "Show more". */
export function orderLists<T extends Sought>(index: Prepared<T>[], q: string, { cityId = null, rules = {} }: { cityId?: string | null; rules?: SearchRules } = {}): { first: Group<T>[]; later: Group<T>[] } {
  const raw = plain(q), s = fold(q);
  if (raw.length < 2) return { first: [], later: [] };
  const rule = Object.hasOwn(rules, raw) ? rules[raw] : undefined, not = new Set(rule?.not);
  const away = (l: T) => !!l.cityId && l.cityId !== cityId, here = (l: T) => !!l.cityId && l.cityId === cityId;
  const city = (l: T) => fold(/ in (.+)$/.exec(l.name)?.[1] ?? ""), elsewhere = (l: T) => away(l) && !(city(l) && s.includes(city(l)));
  const all = new Map(index.flatMap((x) => (x.l.type ? [] : [[x.l.id, x.l] as const]))), groups = new Map<string, { lead: T; hit: Hit<T> | null; parts: Hit<T>[] }>();
  for (const x of index) {
    const on = rule?.first === keyOf(x.l), f = fit(x, raw, s) ?? (on ? { tier: 3, exact: false, named: false, why: "hand" as const } : null);
    if (!f || not.has(keyOf(x.l))) continue;
    const up = bigger(x.l), lead = (up && all.get(up)) || x.l;
    if (not.has(lead.id) || (lead !== x.l && elsewhere(x.l) && !f.exact)) continue;
    const g = groups.get(keyOf(lead)) ?? { lead, hit: null, parts: [] };
    if (lead === x.l) g.hit = { ...f, l: x.l }; else g.parts.push({ ...f, l: x.l });
    groups.set(keyOf(lead), g);
  }
  const real = (l: T) => ((l.followers ?? 0) >= REAL ? l.followers! : 0), start = (l: T) => l.start ?? 1e6;
  const among = (a: Hit<T>, b: Hit<T>) => Number(b.l.id === rule?.first) - Number(a.l.id === rule?.first) || Number(b.exact) - Number(a.exact) || Number(b.named) - Number(a.named) || b.tier - a.tier
    || Number(!!a.l.quiet) - Number(!!b.l.quiet) || real(b.l) - real(a.l) || start(a.l) - start(b.l) || b.l.total - a.l.total;
  const rows = [...groups.values()].map((g) => {
    const parts = g.parts.sort(among), hits = [...(g.hit ? [g.hit] : []), ...parts];
    const said = hits.filter((h) => h === g.hit || h.named || !g.hit);
    const meant = parts.filter((p) => p.l.id === rule?.first || !g.hit || (p.exact && !g.hit.exact) || p.tier > g.hit.tier).length;
    return {
      g: { ...g, parts, meant }, top: hits.some((h) => keyOf(h.l) === rule?.first), exact: hits.some((h) => h.exact), 
      // A type ("Music museums") is a cut of its list, so it lifts that less than a list with a name of its own does.
      tier: Math.max(...said.map((h) => (h.l.type && g.hit !== h ? Math.min(h.tier, 2.9) : h.tier))), best: Math.max(...hits.map((h) => h.tier)),
      start: Math.min(...hits.map((h) => start(h.l)), start(g.lead)), real: Math.max(real(g.lead), ...hits.map((h) => real(h.l))),
    };
  }).sort((a, b) => Number(b.top) - Number(a.top) || Number(b.exact) - Number(a.exact) || b.tier - a.tier
    || Number(here(b.g.lead)) - Number(here(a.g.lead)) || Number(away(a.g.lead)) - Number(away(b.g.lead)) || Number(!!a.g.lead.quiet) - Number(!!b.g.lead.quiet)
    || b.real - a.real || Number(!!a.g.lead.byPeople) - Number(!!b.g.lead.byPeople) || a.start - b.start || Number(!!b.g.lead.catalogue) - Number(!!a.g.lead.catalogue) || b.g.lead.total - a.g.lead.total);
  const most = Math.max(0, ...rows.map((r) => r.best)), floor = most >= 3 ? 3 : most >= 2.5 ? 2.5 : 0;
  const fits = (r: (typeof rows)[number]) => r.top || (r.best >= floor && (!elsewhere(r.g.lead) || r.exact));
  const first = rows.filter(fits).map((r) => r.g), later = rows.filter((r) => !fits(r)).map((r) => r.g);
  return first.length ? { first, later } : { first: later, later: [] };
}

/** At most six subjects, the rest behind "Show more". */
export const SUBJECTS = 6;
/** How many parts show below a list: of the first one two (three when that is all), of the others only what was meant. */
export const partsShown = (at: number, parts: number, meant: number) => (at > 0 ? Math.min(meant, 2) : parts === 3 ? 3 : Math.min(2, parts));
