/**
 * The pages somebody came through in this tab, newest last. The app on a home screen has no back button of a browser, and the
 * browser doesn't tell a page what is behind it, so we keep it ourselves: only paths, only in this tab.
 */
const KEY = "trail", MOST = 30;
/** Never a place to go back to: you signed in, or made the list you are on. */
const PASSING = /^\/(login|auth|start|make)(\/|$)/;

const read = (): string[] => { try { const t = JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); return Array.isArray(t) ? t : []; } catch { return []; } };

/** `went`: this page came through back or forward, not through a link. `fresh`: somebody came in from outside, so nothing of ours is behind it. */
export function noteTrail(path: string, went: boolean, fresh: boolean) {
  const t = fresh ? [] : read();
  if (t.at(-1) === path) return;
  if (went && t.at(-2) === path) t.pop(); else t.push(path);
  try { sessionStorage.setItem(KEY, JSON.stringify(t.slice(-MOST))); } catch { /* without it, back goes to Home */ }
}

/** Is the page behind this one ours, and one to return to? */
export function canGoBack(path: string): boolean {
  const t = read(), before = t.at(-2);
  return t.at(-1) === path && !!before && !PASSING.test(before) && history.length > 1;
}

/** Back on this page from a thing that was opened on it. Only while the page draws: after that this page is the newest itself. */
export function fromThing(path: string): boolean {
  const t = read();
  return t.at(-2) === path && !!t.at(-1)?.startsWith("/e/");
}
