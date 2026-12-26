import "server-only";
import countries from "@/components/map/countries.json";
import type { Place } from "@/lib/own-lists";

// One country: [ISO code, tiny, polygons]. A ring is one flat array of steps of 1/40 degree (scripts/world/build-detail.mjs).
const STEP = 40;
const ALL = countries as unknown as [string, number, number[][][]][];

function inside(ring: number[], x: number, y: number): boolean {
  let px = 0, py = 0, hit = false;
  const pts: [number, number][] = [];
  for (let i = 0; i < ring.length; i += 2) { px += ring[i]; py += ring[i + 1]; pts.push([px, py]); }
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}
/** The country a spot is in, from our own map. Null at sea, or just off a coast that is drawn a little too smooth. */
export function countryAt(lat: number, lng: number): string | null {
  const x = lng * STEP, y = lat * STEP;
  return ALL.find(([iso, , shapes]) => iso && shapes.some((rings) => inside(rings[0], x, y) && !rings.slice(1).some((hole) => inside(hole, x, y))))?.[0] ?? null;
}

const some = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
/** What a place turns into on a thing. A file often has only the spot: the country then comes from our own map. */
export const placeFields = (p: Place) => {
  const lat = Number(p.lat), lng = Number(p.lng);
  return { lat, lng, country: some(p.country, 2) ?? countryAt(lat, lng) ?? undefined, city: some(p.city, 100), address: some(p.address, 200), osm: some(p.osm, 20), overture: some(p.overture, 10), kind: some(p.kind, 60) };
};
