import type { Place } from "@/lib/own-lists";

/** One place found on the map, with the line that tells it apart from others of that name. */
export type FoundPlace = { name: string; line: string; type?: string; /** A city, town or village itself, not something in it. */ town?: true; place: Place };

// The few kinds of place we have a category for.
const TYPE: Record<string, string> = { "amenity.restaurant": "restaurant", "leisure.stadium": "stadium", "tourism.museum": "museum", "highway.raceway": "race_track" };
const type = (kind: string) => TYPE[kind] && { type: TYPE[kind] };
const text = (from: Record<string, unknown>, k: string) => (from[k] == null ? "" : String(from[k]).trim());

/** What we take for a city: also a village, never a part of one. */
const TOWN = new Set(["city", "town", "village", "municipality", "hamlet"]);

/** The same place once, with the line below it. */
function oneOfEach(all: { name: string; street: string; city: string; country: string; code: string; osm: string; kind: string; /** Only for a city, town or village: the state or county, because many share a name. */ region?: string | null; lat: number; lng: number }[]): FoundPlace[] {
  const seen = new Set<string>();
  return all.flatMap((p): FoundPlace[] => {
    const name = p.name || p.street;
    const town = p.region != null, line = [...new Set(town ? [p.region!, p.country] : [p.name ? p.street : "", p.city, p.country])].filter((x) => x && x !== name).join(", ");
    if (!name || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || seen.has(`${name}|${line}`)) return [];
    seen.add(`${name}|${line}`);
    return [{
      name: name.slice(0, 200), line, ...type(p.kind), ...(town && { town }),
      place: {
        lat: p.lat, lng: p.lng, ...(/^[A-Za-z]{2}$/.test(p.code) && { country: p.code.toUpperCase() }),
        ...(p.city && { city: p.city.slice(0, 100) }), ...(p.street && { address: p.street.slice(0, 200) }), ...(/^[NWR]\d{1,15}$/.test(p.osm) && { osm: p.osm }),
      },
    }];
  });
}

/** Reads what Nominatim answers (format jsonv2, https://nominatim.org/release-docs/latest/api/Output/). */
export function readNominatim(json: unknown): FoundPlace[] {
  return oneOfEach((Array.isArray(json) ? json as Record<string, unknown>[] : []).map((r) => {
    const a = (r.address ?? {}) as Record<string, unknown>, name = text(r, "name"), road = text(a, "road");
    return {
      name, street: road === name ? "" : [road, text(a, "house_number")].filter(Boolean).join(" "),
      city: ["city", "town", "village", "municipality"].map((k) => text(a, k)).find(Boolean) ?? "", country: text(a, "country"), code: text(a, "country_code"),
      osm: `${text(r, "osm_type").slice(0, 1).toUpperCase()}${text(r, "osm_id")}`, kind: `${text(r, "category")}.${text(r, "type")}`,
      region: ["place", "boundary"].includes(text(r, "category")) && TOWN.has(text(r, "addresstype")) ? text(a, "state") || text(a, "county") : null, lat: Number(r.lat ?? NaN), lng: Number(r.lon ?? NaN),
    };
  }));
}

// Words people put before a name that the map often leaves out: Café de Jaren is "De Jaren" there.
const KIND = /^(the|caf[eé]|coffee|restaurant|bar|pub|bistro|brasserie|hotel|museum|theat(er|re)|bakery|bakkerij|eetcaf[eé]|strandtent)$/i;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The same search without such words, or null when that leaves nothing else to look for. */
export function withoutKind(q: string): string | null {
  const words = q.split(/\s+/), rest = words.filter((w) => !KIND.test(w));
  return rest.length < words.length && rest.join("").length > 2 ? rest.join(" ") : null;
}

/** Whether one of the places found has a word of the name in it, apart from "café" and such. */
export function isAbout(q: string, found: FoundPlace[]): boolean {
  const words = plain(withoutKind(q) ?? q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  return found.some((f) => !words.length || words.some((w) => plain(f.name).includes(w)));
}

type Feature = { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string | number | undefined> };

/** Reads what Photon answers (https://github.com/komoot/photon, OpenStreetMap data). */
export function readPhoton(json: unknown): FoundPlace[] {
  return oneOfEach(((json as { features?: Feature[] } | null)?.features ?? []).map((f) => {
    const p = f.properties ?? {}, at = f.geometry?.coordinates;
    return {
      name: text(p, "name"), street: [text(p, "street"), text(p, "housenumber")].filter(Boolean).join(" "),
      city: text(p, "city") || text(p, "town") || text(p, "village") || (text(p, "osm_key") === "place" ? "" : text(p, "county")), country: text(p, "country"), code: text(p, "countrycode"),
      osm: `${text(p, "osm_type")}${text(p, "osm_id")}`, kind: `${text(p, "osm_key")}.${text(p, "osm_value")}`,
      region: text(p, "osm_key") === "place" && TOWN.has(text(p, "osm_value")) ? text(p, "state") || text(p, "county") : null, lat: at?.[1] ?? NaN, lng: at?.[0] ?? NaN,
    };
  }));
}

/** Reads what Geoapify answers while somebody types (format json, https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/). A country, state or postcode is no answer here. */
export function readGeoapify(json: unknown): FoundPlace[] {
  const rows = (json as { results?: Record<string, unknown>[] } | null)?.results;
  return oneOfEach((Array.isArray(rows) ? rows : []).filter((r) => !["country", "state", "county", "postcode", "unknown"].includes(text(r, "result_type"))).map((r) => {
    const kind = text(r, "result_type"), town = kind === "city", street = [text(r, "street"), text(r, "housenumber")].filter(Boolean).join(" ");
    return {
      name: town ? text(r, "city") || text(r, "name") : text(r, "name") === text(r, "street") ? "" : text(r, "name"), street: town ? "" : street,
      city: town ? "" : text(r, "city") || text(r, "county"), country: text(r, "country"), code: text(r, "country_code"), osm: "", kind: "",
      region: town ? text(r, "state") || text(r, "county") : null, lat: Number(r.lat ?? NaN), lng: Number(r.lon ?? NaN),
    };
  }));
}
