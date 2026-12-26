import type { PinnedFact } from "@/lib/list-facts";
import type { ProfileList } from "@/lib/profile";
import { isFinished } from "@/lib/total";

/** The parts of your own profile below your name and pins. */
export const PARTS = ["lists", "later", "diary"] as const;
export type Part = (typeof PARTS)[number];
/** How somebody arranged their profile. Empty pins: the usual order. */
export type Layout = { parts: Part[]; pins: string[] };

/** The parts to show, in order. Nothing kept yet means all of them. */
export const partsOf = (kept: string[] | null | undefined): Part[] => (kept ? kept.flatMap((k) => PARTS.find((p) => p === k) ?? []) : [...PARTS]);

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

/** The parts next to each other on a computer: the first with the most room. For later goes under the part it follows. */
export function columns(parts: Part[]): Part[][] {
  const out: Part[][] = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last && (p === "later" || last.every((x) => x === "later"))) last.push(p); else out.push([p]);
  }
  return out;
}
