import { matchNames, matchVenues } from "@/app/own-list-actions";
import { togetherByName } from "@/lib/bring-in";
import { categoryNames } from "@/lib/categories";
import type { LogInput } from "@/lib/log-input";
import { autoPick, candidates, fitOf, MAX_NAMES, pickVenue, sortOf, type Pick, type Place } from "@/lib/own-lists";

/** One name of a file, with every time somebody did it. */
export type Thing = ReturnType<typeof togetherByName>[number];
const key = (v: { name: string; city?: string }) => `${v.name}|${v.city ?? ""}`;

/** What to log of a line of a file. A theatre we don't know stays the words of the file. */
export async function visitsOf(part: Thing[]): Promise<(t: Thing, id?: string) => LogInput[]> {
  const where = [...new Map(part.flatMap((t) => t.done.flatMap((d) => (d.venue ? [[key(d.venue), d.venue] as const] : [])))).values()];
  const venues = where.length ? await matchVenues(where).catch(() => []) : [];
  const at = new Map(venues.flatMap((v) => { const hit = pickVenue(v); return hit ? [[key(v), { name: hit.name, ...(hit.city && { city: hit.city }), id: hit.id }] as const] : []; }));
  return (t, id = "") => t.done.map((d) => ({ entityId: id, status: "logged" as const, year: d.day?.year, month: d.day?.month, day: d.day?.day, rating: d.rating,
    ...(d.with.length && { companions: d.with }), ...(d.venue && { fields: { venue: at.get(key(d.venue)) ?? d.venue } }) }));
}

/** Looks the names up for a list of their own, at most 500 at a time, and hands each part over. Gives back what went wrong. */
export async function inParts(things: Thing[], about: string, kind: string | null, say: (done: number) => void, give: (picks: Pick[]) => Promise<string | null>): Promise<string | null> {
  for (let i = 0; i < things.length; i += MAX_NAMES) {
    say(i);
    const part = things.slice(i, i + MAX_NAMES);
    const [r, visits] = await Promise.all([matchNames(part.map((t) => t.name), about).catch(() => ({ ok: false as const, error: "No connection. Try again." })), visitsOf(part)]);
    if (!r.ok) return r.error;
    const fit = fitOf(r.data.rows, sortOf(about, kind, categoryNames()), r.data.country), found = new Map(r.data.rows.map((m) => [m.name, m]));
    const error = await give(part.map((t): Pick => {
      const m = found.get(t.name), sure = m ? autoPick(m, fit) : "new", thing = [...(m?.exact ?? []), ...(m?.like ?? [])].find((x) => x.id === sure);
      const all = visits(t, thing?.id), more = { note: t.note, ...(all.length && { visits: all }) };
      if (thing) return { ...thing, ...more };
      return { name: t.name, place: t.place as Place | undefined, address: t.address, ...more, ...(!sure && m && { which: true, options: candidates(m, fit) }) };
    }));
    if (error) return error;
  }
  return null;
}
