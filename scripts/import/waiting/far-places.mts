import countries from "../../../src/components/map/countries.json" with { type: "json" };
/** What Wikidata's country doesn't tell of a place, for the catalogues that nature.mts and landmarks.mts make. */
/** Places that belong to a country without counting for it: country, territory, its middle and how many kilometres around that. */
export const TERRITORIES: [string, string, number, number, number][] = [
  ["GB", "AI", 18.2, -63.05, 30], ["GB", "BM", 32.3, -64.8, 40], ["GB", "FK", -51.7, -59.2, 250], ["GB", "GG", 49.55, -2.45, 40], ["GB", "GI", 36.13, -5.35, 6],
  ["GB", "IM", 54.23, -4.55, 32], ["GB", "JE", 49.21, -2.13, 20], ["GB", "KY", 19.5, -80.6, 130], ["GB", "MS", 16.74, -62.19, 15], ["GB", "SH", -15.95, -5.7, 60], ["GB", "SH", -7.95, -14.36, 40], ["GB", "SH", -37.1, -12.4, 120], ["GB", "SH", -40.35, -9.9, 60],
  ["GB", "TC", 21.8, -71.8, 110], ["GB", "VG", 18.5, -64.5, 45], ["FR", "BL", 17.9, -62.83, 9], ["FR", "GF", 4, -53, 330], ["FR", "GP", 16.2, -61.5, 75],
  ["FR", "MF", 18.08, -63.06, 9], ["FR", "MQ", 14.65, -61, 45], ["FR", "NC", -21.3, 165.5, 450], ["FR", "PF", -15, -145, 2400], ["FR", "PM", 46.95, -56.3, 40],
  ["FR", "RE", -21.12, 55.53, 50], ["FR", "WF", -13.8, -177.2, 200], ["FR", "YT", -12.83, 45.15, 40], ["US", "AS", -14.3, -170.7, 300], ["US", "GU", 13.45, 144.78, 40],
  ["US", "MP", 17.5, 145.5, 420], ["US", "PR", 18.2, -66.4, 125], ["US", "VI", 18.05, -64.8, 48], ["NL", "AW", 12.52, -69.97, 25], ["NL", "BQ", 12.18, -68.28, 30],
  ["NL", "BQ", 17.55, -63.1, 32], ["NL", "CW", 12.17, -69, 45], ["NL", "SX", 18.04, -63.07, 9], ["DK", "FO", 62, -6.9, 90], ["DK", "GL", 72, -40, 1500],
  ["AU", "CC", -12.17, 96.83, 40], ["AU", "CX", -10.48, 105.63, 30], ["AU", "NF", -29.03, 167.95, 20], ["NZ", "CK", -16, -160, 900], ["NZ", "NU", -19.05, -169.87, 40],
  ["CN", "HK", 22.35, 114.15, 38], ["CN", "MO", 22.16, 113.56, 8], ["FI", "AX", 60.2, 20, 60],
];
/** Far islands that are no place of ours: what stands there ticks no country. What it says as the place: country, name, latitude, longitude, kilometres. */
export const REMOTE: [string, string, number, number, number][] = [
  ["GB", "South Georgia", -54.4, -36.7, 250],
  ["GB", "South Sandwich Islands", -57.8, -26.7, 350],
  ["GB", "Pitcairn Islands", -25, -129.5, 350],
  ["FR", "French Southern Territories", -49.4, 69.5, 300],
  ["FR", "French Southern Territories", -46.4, 52, 150],
  ["FR", "French Southern Territories", -38.3, 77.5, 150],
  ["NO", "Svalbard", 78.5, 17, 500],
  ["NO", "Jan Mayen", 71, -8.4, 80],
  ["NO", "Bouvet Island", -54.4, 3.4, 50],
  ["AU", "Heard Island", -53.1, 73.5, 80],
];
/** The language of a country, for a name that nobody translated. */
export const SPEAKS: Record<string, string> = { NO: "nb", IS: "is", SE: "sv", DK: "da", FI: "fi", ES: "es", IT: "it", FR: "fr", DE: "de", AT: "de", PT: "pt", BR: "pt", MX: "es", CL: "es", AR: "es", PE: "es", CO: "es", EC: "es", BE: "nl", NL: "nl", ZA: "af", SK: "sk", CZ: "cs", PL: "pl", SI: "sl", HR: "hr", RO: "ro", HU: "hu", EE: "et", LV: "lv", LT: "lt", TR: "tr", ID: "id", VN: "vi", US: "en", GB: "en" };

/** The country a spot is in, from our own map: rings of steps of 1/40 degree, as countryAt() in src/lib/where.ts reads them. */
export function countryOn({ lat, lng }: { lat: number; lng: number }): string | null {
  const x = lng * 40, y = lat * 40;
  const inside = (ring: number[]) => {
    let px = 0, py = 0, hit = false;
    const pts: [number, number][] = [];
    for (let i = 0; i < ring.length; i += 2) pts.push([(px += ring[i]), (py += ring[i + 1])]);
    pts.forEach(([ax, ay], i) => { const [bx, by] = pts.at(i - 1)!; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit; });
    return hit;
  };
  return (countries as unknown as [string, number, number[][][]][]).find(([iso, , shapes]) => iso && shapes.some(([ring, ...holes]) => inside(ring) && !holes.some(inside)))?.[0] ?? null;
}
