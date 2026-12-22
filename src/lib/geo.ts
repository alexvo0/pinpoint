import "server-only";
import WORLD from "@/lib/world-paths.json";

/** Web Mercator on a 1000 x 1000 square, the same as scripts/world/build.mjs. */
export function project(lng: number, lat: number): [number, number] {
  const φ = (Math.max(-82, Math.min(82, lat)) * Math.PI) / 180;
  return [((lng + 180) / 360) * 1000, ((1 - Math.log(Math.tan(Math.PI / 4 + φ / 2)) / Math.PI) / 2) * 1000];
}

type Box = [number, number, number, number]; // minX, minY, maxX, maxY
const world = WORLD as unknown as Record<string, [string, number, number, number, number]>;

export type MapData = {
  viewBox: string; r: number;
  countries: { iso: string; d: string; on: boolean }[];
  dots: [number, number, 0 | 1][];
};

/**
 * A map for a list: dots for things with a place (violet when done), or countries filled when done.
 * The view fits what is shown, widened to the given aspect ratio.
 */
export function listMap(
  rows: { lat: number | null; lng: number | null; done: boolean; country: string | null }[],
  opts: { shapes: boolean; aspect: number },
): MapData | null {
  const dots: [number, number, 0 | 1][] = [];
  const on = new Set<string>();
  let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (b: Box) => { box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])]; };

  if (opts.shapes) {
    for (const r of rows) {
      const w = r.country ? world[r.country] : undefined;
      if (!w) continue;
      if (r.done) on.add(r.country!);
      // Fit to the countries on the list, but not to far-flung islands of large ones.
      if (w[3] - w[1] < 400) grow([w[1], w[2], w[3], w[4]]);
    }
  } else {
    for (const r of rows) {
      if (r.lat == null || r.lng == null) continue;
      const [x, y] = project(r.lng, r.lat);
      dots.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100, r.done ? 1 : 0]);
      grow([x, y, x, y]);
    }
    if (dots.length < 2) return null;
  }
  if (!Number.isFinite(box[0])) return null;

  // Pad, keep a minimum size (one city), then widen to the aspect ratio.
  let [x0, y0, x1, y1] = box;
  const pad = Math.max((x1 - x0) * 0.08, (y1 - y0) * 0.08, 4);
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  let w = x1 - x0, h = y1 - y0;
  if (w / h < opts.aspect) { const nw = h * opts.aspect; x0 -= (nw - w) / 2; w = nw; }
  else { const nh = w / opts.aspect; y0 -= (nh - h) / 2; h = nh; }
  if (w > 1000) { x0 = 0; w = 1000; }

  // Draw land a little beyond the view: the box may show more than the view on a wider or taller screen.
  const view: Box = [x0 - w * 0.6, y0 - h * 0.6, x0 + w * 1.6, y0 + h * 1.6];
  const countries = Object.entries(world)
    .filter(([, c]) => c[3] >= view[0] && c[1] <= view[2] && c[4] >= view[1] && c[2] <= view[3])
    .map(([iso, c]) => ({ iso, d: c[0], on: on.has(iso) }));
  const f = (n: number) => Math.round(n * 10) / 10;
  return { viewBox: `${f(x0)} ${f(y0)} ${f(w)} ${f(h)}`, r: w / (dots.length < 40 ? 75 : dots.length < 300 ? 130 : 210), countries, dots };
}
