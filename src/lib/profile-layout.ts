import type { PinnedFact } from "@/lib/list-facts";
import type { Audience } from "@/lib/nearby";
import type { ProfileList } from "@/lib/profile";
import { isFinished, showsTotal } from "@/lib/total";

/** What can stand below your name, in the usual order. The map is an extra: off until somebody puts it there (Alex, 28 Dec 2026). */
export const PARTS = ["pins", "lists", "map", "later", "diary"] as const;
export type Part = (typeof PARTS)[number];
/** How somebody arranged their profile. Empty pins: the usual order. */
export type Layout = { parts: Part[]; pins: string[]; /** Who sees the map. */ mapFor: Audience; /** The ready choice of pins came already. */ pinsAsked: boolean };
/** Where somebody has been: country codes, how many cities, and the list the map leads to. */
export type Been = { codes: string[]; cities: number; slug: string | null };

/** The parts to show, in order. Nothing kept yet means all of them, without the map. */
export const partsOf = (kept: string[] | null | undefined): Part[] => (kept ? kept.flatMap((k) => PARTS.find((p) => p === k) ?? []) : PARTS.filter((p) => p !== "map"));

/** Puts a part back where it usually stands: behind the ones that go before it. */
export function withPart(parts: Part[], p: Part): Part[] {
  const before = PARTS.slice(0, PARTS.indexOf(p)), at = parts.reduce((n, x, i) => (before.includes(x) ? i + 1 : n), 0);
  return [...parts.slice(0, at), p, ...parts.slice(at)];
}

export type Pinned = { key: string; done: boolean } & ({ list: ProfileList; fact?: undefined } | { fact: PinnedFact; list?: undefined });

export const listPin = (list: ProfileList): Pinned => ({ key: list.id, list, done: isFinished(list, list.rule) });
export const factPin = (fact: PinnedFact): Pinned => ({ key: `${fact.list.id}:${fact.key}`, fact, done: false });

/** What is pinned, in the order somebody gave it. What has no place yet comes after: finished lists, then the ones on their way, then facts. */
export function pinned(lists: ProfileList[], facts: PinnedFact[], order: string[]): Pinned[] {
  const pins = lists.filter((l) => l.pin != null).sort((a, b) => a.pin! - b.pin!).map(listPin);
  const all: Pinned[] = [...pins.filter((p) => p.done), ...pins.filter((p) => !p.done), ...facts.map(factPin)];
  const at = (p: Pinned) => { const i = order.indexOf(p.key); return i < 0 ? order.length : i; };
  return all.sort((a, b) => at(a) - at(b));
}

/** The ready choice of pins: finished lists, then the ones you are furthest on, then those without a total. Others are to see these, so what is hidden or private stays out, and one tick says too little. */
export function readyPins(lists: ProfileList[], most: number): ProfileList[] {
  const rank = (l: ProfileList) => (isFinished(l, l.rule) ? 3 : showsTotal(l, l.rule) && l.total ? 1 + l.done / l.total : l.done / 1e9);
  return lists.filter((l) => !l.hidden && l.open !== false && l.done > 1).map((l, i) => ({ l, i })).sort((a, b) => rank(b.l) - rank(a.l) || a.i - b.i).slice(0, most).map((x) => x.l);
}
