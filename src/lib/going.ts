/** The page somebody just tapped, until it is on screen. */
let to: string | null = null, end: ReturnType<typeof setTimeout> | undefined;
const heard = new Set<() => void>();

export function going(path: string | null) {
  clearTimeout(end);
  // It never came (no connection, say): then what stood there is still the page.
  if (path) end = setTimeout(() => going(null), 6000);
  if (path === to) return;
  to = path;
  heard.forEach((f) => f());
}
export const goingTo = () => to;
export function onGoing(f: () => void) { heard.add(f); return () => { heard.delete(f); }; }
