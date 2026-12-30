import type { ListLook } from "@/lib/categories";

/** The lists somebody opened last, only on this device, for "Opened last" in search (Alex, 30 Dec 2026). Gone when they sign out. */
export type Opened = { /** Its address. */ href: string; name: string; categoryKey: string | null; look: ListLook; /** "1 of 8 finished", or how long a short one is, or nothing. */ line: string; /** What Follow there follows. Null: they follow it, or made it. */ follow: { list: string; part: string | null } | null };
const KEY = "opened", MOST = 3;
const ok = (x: unknown): x is Opened => { const o = x as Opened | null; return !!o && typeof o.name === "string" && typeof o.line === "string" && /^\/[^/\\]/.test(o.href) && !!o.look; };

export function readOpened(kept: string | null): Opened[] {
  try { const v: unknown = JSON.parse(kept || "[]"); return Array.isArray(v) ? v.filter(ok).slice(0, MOST) : []; } catch { return []; }
}
export const keptOpened = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export function noteOpened(o: Opened) {
  try { localStorage.setItem(KEY, JSON.stringify([o, ...readOpened(keptOpened()).filter((x) => x.href !== o.href)].slice(0, MOST))); } catch { /* it only saves looking */ }
}
/** Followed from there: the row stays, without its button. */
export function followedOpened(href: string) {
  try { localStorage.setItem(KEY, JSON.stringify(readOpened(keptOpened()).map((x) => (x.href === href ? { ...x, follow: null } : x)))); } catch { /* the next visit says so */ }
}
export function forgetOpened() { try { localStorage.removeItem(KEY); } catch { /* nothing was kept then */ } }
