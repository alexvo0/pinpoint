/** The question Android browsers let us ask: put this app on the home screen? Not in Safari. */
export type InstallAsk = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// The browser offers it once, soon after the page opens, and Settings needs it later.
let kept: InstallAsk | null = null;
export const keepAsk = (e: Event | null) => { kept = e as InstallAsk | null; };
/** Can be used once. */
export const takeAsk = () => { const e = kept; kept = null; return e; };

/** Opened from the home screen, so without the bars of a browser. */
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export type Device = "iphone" | "android" | "other";
/** What the browser calls itself. A newer iPad says it is a Mac, which only the browser itself can tell apart. */
export const deviceOf = (agent: string): Device => (/iPhone|iPod|iPad/.test(agent) ? "iphone" : /Android/.test(agent) ? "android" : "other");
export const device = (): Device => (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "iphone" : deviceOf(navigator.userAgent));

const OWN = "own-sign-in";
/**
 * The first time the icon is opened on an iPhone, iPad or Mac: swap the sign-in that was copied from Safari for one of its own (src/app/auth/own/route.ts).
 * Safari's `localStorage` isn't copied, so what is written there says that this icon has done it. Elsewhere the icon and the browser share one sign-in.
 */
export async function ownSignIn() {
  try {
    if (!isInstalled() || !/^Apple/.test(navigator.vendor) || localStorage.getItem(OWN)) return;
    const r = await fetch("/auth/own", { method: "POST", cache: "no-store" });
    if (r.ok) localStorage.setItem(OWN, "1");
  } catch { /* No connection: the next time it opens. */ }
}
