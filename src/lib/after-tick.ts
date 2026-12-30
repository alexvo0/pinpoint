/** A tick on a list, for what the page of that list does with it (src/components/after-tick.tsx). */
export type Ticked = { listId: string; entityId: string; on: boolean; /** Ticked through another log before, so it was in the count already. */ counted: boolean; /** In the pop-up to add things. */ adding: boolean };
const EVENT = "pp-ticked";
export const tellTicked = (t: Ticked) => { window.dispatchEvent(new CustomEvent<Ticked>(EVENT, { detail: t })); };
export function onTicked(f: (t: Ticked) => void) {
  const go = (e: Event) => f((e as CustomEvent<Ticked>).detail);
  window.addEventListener(EVENT, go);
  return () => window.removeEventListener(EVENT, go);
}

/** What the ticks of this page add to what the server counted: which are on, and which of those it can't know of yet. */
export type Ticks = { on: string[]; fresh: string[] };
export const NO_TICKS: Ticks = { on: [], fresh: [] };
export const withTick = (now: Ticks, t: Ticked): Ticks => {
  const on = now.on.filter((x) => x !== t.entityId), fresh = now.fresh.filter((x) => x !== t.entityId);
  return t.on ? { on: [...on, t.entityId], fresh: t.counted ? fresh : [...fresh, t.entityId] } : { on, fresh };
};
