/**
 * How long somebody waits after a tap, measured where it counts: on the phone. Per tap only the kind of page and two times go
 * out, a few taps together when the app is put away; never which page, who or where. The back-end shows them under Health.
 */
type Kind = "open" | "home" | "explore" | "list" | "thing" | "profile" | "rest";
const kept: [Kind, number, number | null][] = [];
/** After this long nobody is still waiting for it. */
const GIVE_UP = 15_000, EVERY = 40;
let turn = 0;

const kindOf = (path: string): Kind => (path === "/" ? "home" : path.startsWith("/explore") ? "explore" : /(^|\/)l\//.test(path) ? "list" : path.startsWith("/e/") ? "thing" : path.startsWith("/u/") ? "profile" : "rest");
const seen = (x: Element) => x.getClientRects().length > 0;
const some = (what: string) => [...document.querySelectorAll(what)].some((x) => seen(x) && !x.closest("dialog"));

function follow(kind: Kind, from: number, there: () => boolean, first: number | null) {
  const mine = ++turn;
  let shown = first;
  const done = (ready: number | null) => { if (shown !== null) kept.push([kind, Math.round(shown), ready && Math.round(ready)]); if (kept.length >= 20) sendPace(); };
  const look = () => {
    const now = performance.now() - from;
    // On to the next page, or the app was put away: what was measured until then.
    if (mine !== turn || document.visibilityState !== "visible" || now > GIVE_UP) return done(null);
    if (shown === null && (there() || some("[data-ahead]"))) shown = now;
    if (there() && !some("[data-ahead],main [data-last],main [aria-label=Loading]")) return done(now);
    setTimeout(look, EVERY);
  };
  look();
}

/** Somebody tapped a link to this page. */
export function tapped(path: string) {
  follow(kindOf(path), performance.now(), () => location.pathname === path, null);
}
/** The app was opened: counted from the start of the page. */
export function opened() {
  const paint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
  if (document.visibilityState === "visible" && performance.now() < GIVE_UP) follow("open", 0, () => true, paint ?? performance.now());
}
export function sendPace() {
  if (!kept.length) return;
  try { navigator.sendBeacon("/pace", new Blob([JSON.stringify(kept.splice(0, 40))], { type: "application/json" })); } catch { /* then without */ }
}
