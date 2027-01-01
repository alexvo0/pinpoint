/**
 * How long somebody waits after a tap, measured where it counts: on the phone. Per tap only the kind of page and two times go
 * out, a few taps together when the app is put away; never which page, who or where. The back-end shows them under Health.
 */
type Kind = "open" | "home" | "explore" | "list" | "thing" | "profile" | "rest" | "tick" | "admin";
const kept: [Kind, number, number | null][] = [];
/** After this long nobody is still waiting for it. */
const GIVE_UP = 15_000, EVERY = 40;
let turn = 0, listens = false;
/** Ends what is being measured now, with what is known of it. */
let end: (() => void) | null = null;

const kindOf = (path: string): Kind => (path === "/" ? "home" : path.startsWith("/explore") ? "explore" : /(^|\/)l\//.test(path) ? "list" : path.startsWith("/e/") ? "thing" : path.startsWith("/u/") ? "profile" : /^\/admin(\/|$)/.test(path) ? "admin" : "rest");
const seen = (x: Element) => x.getClientRects().length > 0;
const some = (what: string) => [...document.querySelectorAll(what)].some((x) => seen(x) && !x.closest("dialog"));

function follow(kind: Kind, from: number, there: () => boolean, first: number | null) {
  end?.();
  const mine = ++turn;
  let shown = first;
  const done = (ready: number | null) => { if (mine !== turn) return; turn++; end = null; if (shown !== null) kept.push([kind, Math.round(shown), ready && Math.round(ready)]); if (kept.length >= 20) sendPace(); };
  end = () => done(null);
  const look = () => {
    if (mine !== turn) return;
    const now = performance.now() - from;
    if (now > GIVE_UP) return done(null);
    if (shown === null && (there() || some("[data-ahead]"))) shown = now;
    if (there() && !some("[data-ahead],main [data-last],main [aria-label=Loading]")) return done(now);
    setTimeout(look, EVERY);
  };
  look();
}

/** A tick: from the tap until the server has it. The box itself is there at once, so this says how long that is still a promise. */
export function tickTook(ms: number) {
  if (ms >= 60_000) return;
  kept.push(["tick", Math.round(ms), Math.round(ms)]);
  if (kept.length >= 20) sendPace();
}
/** Somebody tapped a link to this page. */
export function tapped(path: string) {
  follow(kindOf(path), performance.now(), () => location.pathname === path, null);
}
/**
 * An iPhone stops a page the moment it is put away: what still has to be done a little later is never done. So what is being
 * measured ends there, and everything goes out at once. Heard for as long as the app is open, in the back-end too.
 */
function away() {
  if (document.visibilityState === "visible") return;
  end?.();
  sendPace();
}
/** The app was opened: counted from the start of the page. Not in the back-end (`count` off), which only times its taps. */
export function opened(count = true) {
  if (listens) return;
  listens = true;
  document.addEventListener("visibilitychange", away);
  addEventListener("pagehide", () => { end?.(); sendPace(); });
  if (!count) return;
  const paint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
  if (document.visibilityState === "visible" && performance.now() < GIVE_UP) follow("open", 0, () => true, paint ?? performance.now());
}
function sendPace() {
  if (!kept.length) return;
  try { navigator.sendBeacon("/pace", new Blob([JSON.stringify(kept.splice(0, 40))], { type: "application/json" })); } catch { /* then without */ }
}
