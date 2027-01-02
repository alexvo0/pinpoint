import type { Draft, LoneList } from "@/lib/admin-types";
import { SHORT_UP_TO } from "./total.ts";

/** The rules for content that can be read from a waiting list, one line each. `open`: nobody said yet, or it goes against a rule. */
export type CheckLine = { key: "part" | "badge" | "picked" | "source" | "size" | "changes" | "missing"; label: string; text: string; open?: string; href?: string };

/** About how much one thing takes in the database, with its lists and places. */
const BYTES = 3_500;

export function checkLines(d: Pick<Draft, "check" | "credit" | "source" | "on" | "hosts" | "could_be_in">, things: (n: number) => string): CheckLine[] {
  const c = d.check ?? {}, n = d.on - d.hosts, part = c.part_of ? d.could_be_in.find((l) => l.id === c.part_of)?.name : null;
  const badge = n >= 2 && n <= SHORT_UP_TO;
  const mb = (n * BYTES) / 1e6;
  return [
    { key: "part", label: "Part of", text: part ?? (c.city ? "Nothing, it belongs to its city" : c.bigger === "none" ? "Nothing, it stands by itself" : c.bigger ? `Nothing yet. ${c.bigger} is still to make` : "Not decided"), ...(!part && !c.city && !c.bigger && { open: "Choose where it belongs" }) },
    { key: "badge", label: "Badge", text: badge ? "For who finishes it" : `None, over ${SHORT_UP_TO} things` },
    { key: "picked", label: "Picked by", text: c.picked_by ?? (c.picked_by === null ? "Nobody, only facts" : "Not filled in"), ...(c.picked_url && { href: c.picked_url }),
      ...(c.picked_by === undefined ? { open: "Say who chose what is on it" } : c.picked_by && !c.picked_url ? { open: "A link to their list is missing" } : {}) },
    { key: "source", label: "Source", text: [d.source, d.credit?.licence].filter(Boolean).join(", "), ...(d.credit?.url && { href: d.credit.url }), ...(/\b(NC|ND|SA)\b|ODbL/.test(d.credit?.licence ?? "") && { open: "We can\u2019t use this licence" }) },
    { key: "size", label: "Size", text: `${n.toLocaleString("en")} ${things(n)}, ${mb < 0.01 ? "under 0.01" : mb.toFixed(mb < 1 ? 2 : 1)} MB` },
    { key: "changes", label: "Changes", text: c.changes ? `${c.changes}${c.leaves === "shows" ? ". What leaves it counts no more" : c.leaves === "counts" ? ". What leaves it keeps counting for who had it" : ""}` : "Not filled in", ...(!c.changes && { open: "Say when we look again" }) },
    { key: "missing", label: "Missing ones", text: c.missing === undefined ? "Not filled in" : c.missing ? "People can add them" : "Can\u2019t be added",
      ...(c.missing === undefined ? { open: "Say whether people can add one" } : c.missing && c.picked_by ? { open: "Somebody else decides what is on it" } : {}) },
  ];
}

/** The lists that are part of nothing, by what to do about them. The catalogue that would take most of them comes first. */
export function loneGroups(lists: LoneList[]) {
  const make = new Map<string, LoneList[]>();
  for (const l of lists) if (l.bigger && l.bigger !== "none") make.set(l.bigger, [...(make.get(l.bigger) ?? []), l]);
  return {
    ready: lists.filter((l) => !l.bigger && l.match), open: lists.filter((l) => !l.bigger && !l.match), alone: lists.filter((l) => l.bigger === "none"),
    make: [...make].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])),
  };
}
