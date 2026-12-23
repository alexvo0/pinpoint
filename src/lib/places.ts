import type { Place } from "@/lib/own-lists";

/** One place found on the map, with the line that tells it apart from others of that name. */
export type FoundPlace = { name: string; line: string; type?: string; place: Place };

// The few kinds of place we have a category for.
const TYPE: Record<string, string> = { "amenity.restaurant": "restaurant", "leisure.stadium": "stadium", "tourism.museum": "museum", "highway.raceway": "race_track" };
type Feature = { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string | number | undefined> };

/** Reads what Photon answers (https://github.com/komoot/photon, OpenStreetMap data). */
export function readPlaces(json: unknown): FoundPlace[] {
  const seen = new Set<string>();
  return ((json as { features?: Feature[] } | null)?.features ?? []).flatMap((f): FoundPlace[] => {
    const p = f.properties ?? {}, at = f.geometry?.coordinates;
    const text = (k: string) => (p[k] == null ? "" : String(p[k]).trim());
    if (!at || !at.every(Number.isFinite)) return [];
    const street = [text("street"), text("housenumber")].filter(Boolean).join(" ");
    const name = text("name") || street;
    const city = text("city") || text("town") || text("village") || (text("osm_key") === "place" ? "" : text("county"));
    const line = [...new Set([text("name") ? street : "", city, text("country")])].filter((x) => x && x !== name).join(", ");
    if (!name || seen.has(`${name}|${line}`)) return [];
    seen.add(`${name}|${line}`);
    const osm = `${text("osm_type")}${text("osm_id")}`;
    return [{
      name: name.slice(0, 200), line, ...(TYPE[`${text("osm_key")}.${text("osm_value")}`] && { type: TYPE[`${text("osm_key")}.${text("osm_value")}`] }),
      place: {
        lat: at[1], lng: at[0], ...(/^[A-Za-z]{2}$/.test(text("countrycode")) && { country: text("countrycode").toUpperCase() }),
        ...(city && { city: city.slice(0, 100) }), ...(street && { address: street.slice(0, 200) }), ...(/^[NWR]\d{1,15}$/.test(osm) && { osm }),
      },
    }];
  });
}
