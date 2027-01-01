import { perItem } from "../catalogues/museums.mts";
import type { CityInput } from "../mcdonalds-cities.mts";
import { CURATED } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingThing } from "./types.mts";

/** One line of runs.tsv or races.tsv: something people take part in. */
export type Race = {
  name: string; distance: string | null; km: number | null; /** Wikidata ids of its city and of the race itself. */ city: string; qid: string; iso: string; ended: string;
  /** Category it is about, for all but runs. */ sport?: string; /** For a place Wikidata doesn't have as we need it. */ at?: { lat: number; lng: number; town: string };
};
/** On another list of ours already, under this key. */
const OURS: Record<string, string> = { "London Marathon": "event/london-marathon" };
/** A smaller place is named, and no city of ours. */
const CITY_FROM = 100_000;
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const countryName = new Intl.DisplayNames("en", { type: "region" });

/** The things for a file that waits, with the cities that are new. `live`: Wikidata ids of the cities we have. */
export async function raceThings(rows: Race[], live: Set<string>): Promise<{ things: WaitingThing[]; cities: CityInput[] }> {
  const items = await wd.fetchItems([...new Set(rows.flatMap((r) => [r.city, r.qid]).filter(Boolean))], ["P625"]);
  const pages = new Map((await perItem([...new Set(rows.map((r) => r.qid).filter(Boolean))], "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
  const unknown = [...new Set(rows.map((r) => r.city).filter((c) => c && !live.has(c)))];
  const people = new Map<string, number>();
  for (const { i, n } of await perItem(unknown, "?i wdt:P1082 ?n")) people.set(i, Math.max(people.get(i) ?? 0, Number(n)));

  const cities = new Map<string, CityInput>(), problems: string[] = [];
  const things = rows.map((r): WaitingThing => {
    if (!r.km && !r.sport) problems.push(`${r.name}: no kilometres`);
    const run = r.qid ? items.get(r.qid) : undefined, city = r.city ? items.get(r.city) : undefined;
    const at = r.at ?? (city && wd.coordinates(city)) ?? (run && wd.coordinates(run)) ?? null;
    if (r.city && (!city?.name || !wd.coordinates(city))) problems.push(`${r.name}: nothing known of its city`);
    const linked = city && (live.has(city.id) || (people.get(city.id) ?? 0) >= CITY_FROM) ? city : undefined, town = r.at?.town ?? city?.name;
    if (linked && !live.has(linked.id)) cities.set(linked.id, { qid: linked.id, name: linked.name!, ...at!, country: r.iso, aliases: [] });
    return {
      source: CURATED, key: OURS[r.name] ?? `race/${slug(r.name)}`, qid: r.qid || null, name: r.name,
      place: [town, r.iso && countryName.of(r.iso)].filter(Boolean).join(", "),
      lat: at?.lat ?? null, lng: at?.lng ?? null, countries: r.iso ? [r.iso] : [], city: linked?.id ?? null,
      aliases: (run ? [run.name ?? "", ...run.aliases] : []).filter((a) => a.length >= 3 && a.length <= 60 && a !== r.name).slice(0, 6),
      attributes: {
        ...(r.sport && { sport: r.sport }), ...(r.distance && { distance: r.distance }), ...(r.km && { km: r.km }), ...(r.qid && { wikidata: r.qid }), ...(town && !linked && { city: town }),
        ...(at && { approximate_position: true }), ...(r.ended && { closed: r.ended }),
      },
      score: pages.get(r.qid) ?? 0,
    };
  });
  if (problems.length) throw new Error(problems.join("\n"));
  return { things, cities: [...cities.values()] };
}
