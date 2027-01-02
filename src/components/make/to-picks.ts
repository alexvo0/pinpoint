import { takeKnown } from "@/app/import-actions";
import { matchNames, matchVenues } from "@/app/own-list-actions";
import { togetherByName } from "@/lib/bring-in";
import { categoryNames } from "@/lib/categories";
import type { LogInput } from "@/lib/log-input";
import { autoPick, candidates, fitOf, MAX_NAMES, pickVenue, sortOf, type Pick, type Place, type Sort } from "@/lib/own-lists";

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

/** Names that are no thing of ours yet, but a film, book or artist we know of: those go on the list as that. */
export async function withKnown(picks: Pick[], sort: Sort | null, /** What the file of another app says: the year of each name. */ said?: Map<string, number>): Promise<Pick[]> {
  if (sort === "places") return picks;
  const open = picks.filter((p) => !p.id && !p.which && !("place" in p && p.place) && !("address" in p && p.address)), years = said ? open.flatMap((p) => (said.has(p.name) ? [[p.name, said.get(p.name)!]] : [])) : open.flatMap((p) => (/^\d{4}$/.test(p.note ?? "") ? [[p.name, Number(p.note)]] : []));
  const got: Awaited<ReturnType<typeof takeKnown>> = open.length ? await takeKnown(open.map((p) => p.name), sort, Object.fromEntries(years)).catch((): Awaited<ReturnType<typeof takeKnown>> => ({})) : {}, known = new Map(Object.entries(got));
  return picks.map((p): Pick => { const k = open.includes(p) ? known.get(p.name) : undefined; return k ? { ...k, country: null, note: p.note, ...(p.visits && { visits: p.visits.map((v) => ({ ...v, entityId: k.id })) }) } : p; });
}

/** Looks the names up for a list of their own, at most 500 at a time, and hands each part over. Gives back what went wrong. */
export async function inParts(things: Thing[], about: string, kind: string | null, say: (done: number) => void, give: (picks: Pick[]) => Promise<string | null>, years?: Map<string, number>): Promise<string | null> {
  for (let i = 0; i < things.length; i += MAX_NAMES) {
    say(i);
    const part = things.slice(i, i + MAX_NAMES);
    const [r, visits] = await Promise.all([matchNames(part.map((t) => t.name), about).catch(() => ({ ok: false as const, error: "No connection. Try again." })), visitsOf(part)]);
    if (!r.ok) return r.error;
    const sort = sortOf(about, kind, categoryNames()), fit = fitOf(r.data.rows, sort, r.data.country), found = new Map(r.data.rows.map((m) => [m.name, m]));
    const error = await give(await withKnown(part.map((t): Pick => {
      const m = found.get(t.name), sure = m ? autoPick(m, fit) : "new", thing = [...(m?.exact ?? []), ...(m?.like ?? [])].find((x) => x.id === sure);
      const all = visits(t, thing?.id), more = { note: t.note, ...(all.length && { visits: all }) };
      if (thing) return { ...thing, ...more };
      return { name: t.name, place: t.place as Place | undefined, address: t.address, ...more, ...(!sure && m && { which: true, options: candidates(m, fit) }) };
    }), sort, years));
    if (error) return error;
  }
  return null;
}
