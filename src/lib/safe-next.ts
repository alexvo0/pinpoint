/**
 * Where to send someone after sign-in. Only same-site paths are allowed,
 * so a crafted link cannot bounce people to another website.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}
