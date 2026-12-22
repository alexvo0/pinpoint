import "server-only";
import WORLD from "@/lib/world-paths.json";

/** Web Mercator on a 1000 x 1000 square, the same as scripts/world/build.mjs and my_list_points(). */
export function project(lng: number, lat: number): [number, number] {
  const φ = (Math.max(-82, Math.min(82, lat)) * Math.PI) / 180;
  return [((lng + 180) / 360) * 1000, ((1 - Math.log(Math.tan(Math.PI / 4 + φ / 2)) / Math.PI) / 2) * 1000];
}

/** Back from the square to [lng, lat]. */
function unproject(x: number, y: number): [number, number] {
  return [(x / 1000) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 1000))) * 180) / Math.PI];
}

type Box = [number, number, number, number]; // minX, minY, maxX, maxY
type Dot = [number, number, 0 | 1, number?];
const world = WORLD as unknown as Record<string, [string, number, number, number, number]>;

export type MapData = {
  viewBox: string; r: number;
  /** The same view as west, south, east, north, for the map you can explore. */
  bounds: [number, number, number, number];
  countries: { iso: string; d: string; on: boolean }[];
  /** x, y, done (1/0), and for a group: how many places it stands for. */
  dots: Dot[];
};

/** Pads the box, widens it to the aspect ratio, and picks the land to draw around it. */
function fit(box: Box, aspect: number, on: Set<string>, dots: Dot[]): MapData {
  let [x0, y0, x1, y1] = box;
  const pad = Math.max((x1 - x0) * 0.08, (y1 - y0) * 0.08, 4);
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  let w = x1 - x0, h = y1 - y0;
  if (w / h < aspect) { const nw = h * aspect; x0 -= (nw - w) / 2; w = nw; }
  else { const nh = w / aspect; y0 -= (nh - h) / 2; h = nh; }
  if (w > 1000) { x0 = 0; w = 1000; }
  // Draw land a little beyond the view: the box may show more than the view on a wider or taller screen.
  const view: Box = [x0 - w * 0.6, y0 - h * 0.6, x0 + w * 1.6, y0 + h * 1.6];
  const countries = Object.entries(world)
    .filter(([, c]) => c[3] >= view[0] && c[1] <= view[2] && c[4] >= view[1] && c[2] <= view[3])
    .map(([iso, c]) => ({ iso, d: c[0], on: on.has(iso) }));
  const f = (n: number) => Math.round(n * 10) / 10;
  const r = w / (dots.length < 40 ? 75 : dots.length < 300 ? 130 : 210);
  const [west, north] = unproject(x0, Math.max(0, y0)), [east, south] = unproject(x0 + w, Math.min(1000, y0 + h));
  return { bounds: [Math.max(-180, west), south, Math.min(180, east), north], viewBox: `${f(x0)} ${f(y0)} ${f(w)} ${f(h)}`, r, countries, dots };
}

/** Countries filled when done, fitted to the countries on the list. */
export function listMap(rows: { done: boolean; country: string | null }[], opts: { aspect: number }): MapData | null {
  const on = new Set<string>();
  let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rows) {
    const w = r.country ? world[r.country] : undefined;
    if (!w) continue;
    if (r.done) on.add(r.country!);
    // Not fitted to far-flung islands of large countries.
    if (w[3] - w[1] < 400) box = [Math.min(box[0], w[1]), Math.min(box[1], w[2]), Math.max(box[2], w[3]), Math.max(box[3], w[4])];
  }
  return Number.isFinite(box[0]) ? fit(box, opts.aspect, on, []) : null;
}

/** Dots from points the database already projected: [x, y, done count, count]. A group stands for many places. */
export function pointsMap(points: [number, number, number, number][], aspect: number): MapData | null {
  if (points.length < 1) return null;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const dots: Dot[] = points.map(([x, y, d, n]) => (n > 1 ? [x, y, d > 0 ? 1 : 0, n] : [x, y, d > 0 ? 1 : 0]));
  return fit([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], aspect, new Set(), dots);
}
