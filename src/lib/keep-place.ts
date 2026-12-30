type Placed = { entityId: string; shut?: boolean };

/**
 * The rows of a list as they stand while it is open (Alex, 30 Dec 2026: "no need for the ticked thing to directly jump to the
 * top, losing your spot"). `shown` is what stands there, `rows` what the server says now. A tick changes what a row says,
 * never where it is; the usual order is back the next time the list opens.
 */
export function keepPlace<T extends Placed>(shown: T[], rows: T[], /** Ticked or unticked here: these stay, also when the filter would leave them out. */ ticked: ReadonlySet<string>,
  { moves, start }: { /** The order itself follows from ticks, such as "Last logged". */ moves: boolean; /** The list from its first row, not a later page of it. */ start: boolean }): T[] {
  const had = new Map(shown.map((r) => [r.entityId, r])), now = new Map(rows.map((r) => [r.entityId, r]));
  // A closed thing that was just ticked stays among the closed ones too.
  const as = (r: T): T => { const h = had.get(r.entityId); return h && !!h.shut !== !!r.shut ? { ...r, shut: h.shut } : r; };
  const put = (out: T[], r: T, after: string | null) => { out.splice(after === null ? 0 : out.findIndex((x) => x.entityId === after) + 1, 0, r); };
  if (!moves) {
    const out = rows.map(as);
    let last: string | null = null;
    for (const r of shown) {
      if (now.has(r.entityId)) last = r.entityId;
      else if (ticked.has(r.entityId)) { put(out, r, last); last = r.entityId; }
    }
    return out;
  }
  const out = shown.flatMap((r) => { const n = now.get(r.entityId); return n ? [as(n)] : ticked.has(r.entityId) ? [r] : []; });
  // What is new, such as something just added, comes where the server has it: seen from the rows that didn't move.
  let last: string | null = null;
  for (const r of rows) {
    if (had.has(r.entityId)) { if (!ticked.has(r.entityId)) last = r.entityId; }
    else if (last !== null || start) { put(out, r, last); last = r.entityId; }
  }
  return out;
}
