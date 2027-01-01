/**
 * A thing that is closed stays on its lists and can still be logged; it only says so. In its attributes:
 * `closed` is when it closed ("2026-11", "2019", or "yes" when unknown), absent means open. `reopens` is only
 * used with it, for something shut for a while ("2027-03-19", "2028", or "yes"); once a full date has passed it
 * counts as open again.
 */
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function when(text: string): string | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text);
  if (!m) return null;
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : null;
  return [m[3] && month ? Number(m[3]) : null, month, m[1]].filter(Boolean).join(" ");
}

/** Closed by now, so it doesn't count on a list for who hasn't been there: the same as is_closed() in the database. */
export const isClosed = (closed: unknown, reopens: unknown) => /^Closed/.test(closedText(closed, reopens) ?? "");

/** The words to show, or null when it is open. `today` is "YYYY-MM-DD". */
export function closedText(closed: unknown, reopens: unknown, today = new Date().toISOString().slice(0, 10)): string | null {
  const c = typeof closed === "number" ? String(closed) : typeof closed === "string" ? closed.trim() : "";
  if (!c) return null;
  const r = typeof reopens === "number" ? String(reopens) : typeof reopens === "string" ? reopens.trim() : "";
  if (r) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(r) && r <= today) return null;
    const back = when(r);
    return back ? `Closed, reopens ${back}` : "Closed for now";
  }
  const since = when(c);
  if (!since) return "Closed";
  // Announced for later: not closed yet.
  return c > today.slice(0, c.length) ? `Closes ${since}` : `Closed ${since}`;
}
