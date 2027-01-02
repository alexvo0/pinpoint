/**
 * A row that stands open in a list, and the map beside it (Alex, 2 Jan 2027). On a computer a tap on a row opens it in its place,
 * never over the map; the map shows which one it is, and a dot on the map opens its row.
 */
export type AtRow = { listId: string; id: string; name: string; /** From the map: closes the row. */ close: () => void } | null;

/** Only where the list and its map stand beside each other. */
export const isComputer = () => window.matchMedia("(min-width: 1000px)").matches;

const rows = new Map<string, () => void>(), EVENT = "pp-row";
let at: AtRow = null;
/** A row on this page says how it opens. */
export function canOpen(listId: string, id: string, open: () => void) {
  const key = `${listId}:${id}`;
  rows.set(key, open);
  return () => { if (rows.get(key) === open) rows.delete(key); };
}
/** From the map. False: that row isn't on the page, so the map has to tell what it is itself. */
export function openRow(listId: string, id: string): boolean {
  const open = rows.get(`${listId}:${id}`);
  open?.();
  return !!open;
}
export function tellRow(row: AtRow) { at = row; window.dispatchEvent(new Event(EVENT)); }
export function onRow(f: (row: AtRow) => void) {
  const go = () => f(at);
  window.addEventListener(EVENT, go);
  return () => window.removeEventListener(EVENT, go);
}
