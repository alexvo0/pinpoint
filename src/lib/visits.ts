/**
 * What Vercel's visitor numbers get to know of an address: the sort of page, never which list, thing or person, and nothing
 * behind the question mark (there are ticks, searches and sign-in codes in it). A page that isn't here is "/other", so a new
 * one can't give anything away. Null: not counted at all.
 */
const PLAIN = new Set(["/", "/home", "/start", "/login", "/explore", "/diary", "/later", "/friends", "/notifications", "/settings", "/suggestions", "/make", "/made", "/privacy", "/terms"]);

export function countedAs(path: string): string | null {
  const p = path.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  if (/^\/(admin|auth)(\/|$)/.test(p)) return null;
  if (PLAIN.has(p)) return p;
  if (/^\/l\/[^/]+$/.test(p)) return "/l/list";
  if (/^\/l\/[^/]+\/[^/]+$/.test(p)) return "/l/list/part";
  if (/^\/e\/[^/]+(\/|$)/.test(p)) return "/e/thing";
  if (/^\/u\/[^/]+$/.test(p)) return "/u/profile";
  if (/^\/[^/]+\/l\/[^/]+$/.test(p) || /^\/u\/[^/]+\/l\/[^/]+$/.test(p)) return "/profile/l/list";
  if (/^\/s\/[^/]+$/.test(p)) return "/s/shared-list";
  if (/^\/i\/[^/]+$/.test(p)) return "/i/invite";
  if (p.startsWith("/make/")) return "/make/list";
  return "/other";
}

/** The same for a whole address, as the numbers ask it just before something is sent. */
export function countedUrl(url: string): string | null {
  try {
    const u = new URL(url), as = countedAs(u.pathname);
    return as && u.origin + as;
  } catch { return null; }
}
