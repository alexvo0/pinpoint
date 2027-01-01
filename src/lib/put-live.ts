import type { DraftReady, DraftRow } from "@/lib/admin-types";
import { checkLines } from "./content-check.ts";

/** Several waiting lists live in one go (Alex, 31 Dec 2026): which can, and in what order. */
export type Waiting = DraftRow & { ready: DraftReady | null };

/** Why a list needs a look on its own page first, or null when it can go live as it stands. */
export function needsLook(d: Waiting): string | null {
  if (d.status === "going") return null;
  if (d.status !== "waiting") return "Open it to go on";
  if (d.open) return `${d.open.toLocaleString("en")} to decide`;
  if (d.kind === "update") return null;
  if (!d.on) return "Nothing on it yet";
  const r = d.ready;
  if (!r) return "Open it first";
  if (r.new_category) return "Brings a new category";
  // What it is part of may still have to go live: that is about the order, not about a rule.
  const open = checkLines({ check: r.check, credit: r.credit, source: r.source, on: d.on, hosts: d.aside, could_be_in: [] }, () => "things").filter((l) => l.open && !(l.key === "part" && (r.part_of || r.check?.part_of)));
  return open.length ? open.map((l) => l.open).join(", ") : null;
}

/** The chosen ones in order, the bigger list always before what is part of it, and who has to wait for a list that isn't chosen. */
export function inTurn(chosen: string[], all: Waiting[]): { order: string[]; out: { id: string; why: string }[] } {
  const by = new Map(all.map((d) => [d.id, d])), order: string[] = [], out: { id: string; why: string }[] = [], seen = new Set<string>();
  const put = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const d = by.get(id);
    if (!d) return;
    const look = needsLook(d), r = d.ready;
    if (look) { out.push({ id, why: look }); return; }
    if (d.kind === "new" && d.status === "waiting" && r?.part_of && !r.part_live) {
      if (r.after && chosen.includes(r.after)) put(r.after);
      if (!r.after || !order.includes(r.after)) { out.push({ id, why: `Put ${(r.after && by.get(r.after)?.name) || "the bigger list"} live first` }); return; }
    }
    order.push(id);
  };
  chosen.forEach(put);
  return { order, out };
}
