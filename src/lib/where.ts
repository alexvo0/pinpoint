import "server-only";
import countries from "@/components/map/countries.json";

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
