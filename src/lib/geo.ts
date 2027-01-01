import "server-only";
import WORLD from "@/lib/world-paths.json";
import { together, type OwnPoint } from "@/lib/points";

/** Web Mercator on a 1000 x 1000 square, the same as scripts/world/build.mjs and my_list_points(). */
export function project(lng: number, lat: number): [number, number] {
  const φ = (Math.max(-82, Math.min(82, lat)) * Math.PI) / 180;
  return [((lng + 180) / 360) * 1000, ((1 - Math.log(Math.tan(Math.PI / 4 + φ / 2)) / Math.PI) / 2) * 1000];
}

/** Back from the square to [lng, lat]. */
export function unproject(x: number, y: number): [number, number] {
  return [(x / 1000) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 1000))) * 180) / Math.PI];
}

/** The shapes of all countries, one file every map points at. The version is what scripts/world/build-svg.mjs prints. */
export const WORLD_SVG = "/world.svg?v=dbe6d107";

type Box = [number, number, number, number]; // minX, minY, maxX, maxY
type Dot = [number, number, 0 | 1, number?];
const world = WORLD as unknown as Record<string, [string, number, number, number, number]>;

export type MapData = {
  viewBox: string; r: number;
  /** The same view as west, south, east, north, for the map you can explore. */
  bounds: [number, number, number, number];
  /** Its things are mostly in files, see askList(). */
  filed?: boolean;
  /** When it opens on what you logged: the view with everything on it. */
  all?: [number, number, number, number];
  /** Countries to fill in (ISO codes); the rest of the land is one shape. */
  on: string[];
  /** x, y, done (1/0), and for a group: how many places it stands for. */
  dots: Dot[];
  /** A list of more than 4,000 places: from far only your own, which stand here for the map you can move. */
  own?: OwnPoint[];
  /** Your own that would cover each other, as one with a number: x, y, how many. */
  numbers?: [number, number, number][];
};

/** Pads the box, and widens it to the aspect ratio. */
function fit(box: Box, aspect: number, on: Set<string>, dots: Dot[], least = 4): MapData {
  let [x0, y0, x1, y1] = box;
  const pad = Math.max((x1 - x0) * 0.08, (y1 - y0) * 0.08, least);
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  let w = x1 - x0, h = y1 - y0;
  if (w / h < aspect) { const nw = h * aspect; x0 -= (nw - w) / 2; w = nw; }
  else { const nh = w / aspect; y0 -= (nh - h) / 2; h = nh; }
  if (w > 1000) { x0 = 0; w = 1000; }
  const f = (n: number) => Math.round(n * 10) / 10;
  const r = w / (dots.length < 40 ? 75 : dots.length < 300 ? 130 : 210);
  const [west, north] = unproject(x0, Math.max(0, y0)), [east, south] = unproject(x0 + w, Math.min(1000, y0 + h));
  return { bounds: [Math.max(-180, west), south, Math.min(180, east), north], viewBox: `${f(x0)} ${f(y0)} ${f(w)} ${f(h)}`, r, on: [...on], dots };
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

/** As close as a map comes by itself to what you logged: about the Netherlands with its neighbours. */
const CLOSEST = 40;

/** Dots from points the database already projected: [x, y, done count, count]. A group stands for many places.
 *  `mine`: the map opens on what you logged, and `all` is the view with everything on it. */
export function pointsMap(points: [number, number, number, number][], aspect: number, mine = false): MapData | null {
  if (points.length < 1) return null;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const dots: Dot[] = points.map(([x, y, d, n]) => (n > 1 ? [x, y, d > 0 ? 1 : 0, n] : [x, y, d > 0 ? 1 : 0]));
  const whole: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], all = fit(whole, aspect, new Set(), dots);
  const done = mine ? points.filter((p) => p[2] > 0) : [];
  if (!done.length) return all;
  const dx = done.map((p) => p[0]), dy = done.map((p) => p[1]);
  // Room around them, so none is under a button.
  const wider = (a: number, b: number) => { const more = Math.max((b - a) * 0.15, (CLOSEST - (b - a)) / 2); return [a - more, b + more]; };
  const [x0, x1] = wider(Math.min(...dx), Math.max(...dx)), [y0, y1] = wider(Math.min(...dy), Math.max(...dy));
  const near = fit([x0, y0, x1, y1], aspect, new Set(), dots);
  const width = (m: MapData) => Number(m.viewBox.split(" ")[2]);
  // Hardly closer than the whole list: then the whole list.
  return width(near) > width(all) * 0.8 ? all : { ...near, all: all.bounds };
}

/** Half the width of a map that opens on a city, on the square of 1000: the city itself, or with what is around it. */
const CITY = 0.6;
const REGION = 1.5;

/**
 * The map of a list with more than 4,000 places (Alex, 29 Dec 2026): only what you ticked, with a number where those are close
 * together. With nothing ticked it opens on the city you are in (`near`, places as [lng, lat]), else it shows all of it as a haze.
 */
export function longMap(haze: [number, number, number, number][], own: OwnPoint[], opts: { mine: boolean; near: { at: [number, number]; places: [number, number][] } | null }): MapData | null {
  if (!own.length) {
    const near = opts.near && nearMap(opts.near.at, opts.near.places);
    const map = near ?? pointsMap(haze, 2);
    return map && { ...map, own };
  }
  const points = own.map(([x, y]): [number, number, number, number] => [x, y, 1, 1]);
  // A part opens on all of that part, the whole list on what is yours.
  const map = pointsMap(opts.mine ? points : haze, 2, opts.mine);
  if (!map) return null;
  // As on the map that takes its place (`own` in engine.ts), on a phone: per whole zoom step those within 30 px are one.
  const width = Number(map.viewBox.split(" ")[2]), all = together(points.map(([x, y]) => [x, y]), 58.6 / 2 ** Math.max(0, Math.floor(Math.log2(700 / width))));
  return { ...map, all: undefined, own, r: width / 130, dots: all.filter((d) => d[2] === 1).map(([x, y]) => [x, y, 1]), numbers: all.filter((d) => d[2] > 1) };
}

function nearMap(at: [number, number], places: [number, number][]): MapData | null {
  const [cx, cy] = project(...at), dots = places.map(([lng, lat]) => project(lng, lat));
  for (const half of [CITY, REGION]) {
    const inside = dots.filter(([x, y]) => Math.abs(x - cx) < half && Math.abs(y - cy) < half / 2);
    if (inside.length < 5) continue;
    const map = fit([cx - half, cy - half / 2, cx + half, cy + half / 2], 2, new Set(), inside.map(([x, y]) => [x, y, 0]), 0);
    return { ...map, r: half / 37 };
  }
  return null;
}

/** West, south, east and north of what nearMap() looks at. */
export function around([lng, lat]: [number, number]): [number, number, number, number] {
  const [x, y] = project(lng, lat);
  return [...unproject(x - REGION, y + REGION / 2), ...unproject(x + REGION, y - REGION / 2)];
}

/** A calm map around one place, wide enough to see which country it is in. */
export function placeMap([lng, lat]: [number, number], done: boolean): MapData {
  const [x, y] = project(lng, lat);
  const m = fit([x - 11, y - 5, x + 11, y + 5], 1.88, new Set(), [[x, y, done ? 1 : 0]]);
  return { ...m, r: m.r * 1.5 };
}

/** The place of a thing as the database sends it: a point in hexadecimal (EWKB). */
export function pointOf(geog: unknown): [number, number] | null {
  if (typeof geog !== "string" || !/^([0-9a-f]{42}|[0-9a-f]{50})$/i.test(geog)) return null;
  const b = Buffer.from(geog, "hex"), little = b[0] === 1, at = b.length - 16;
  const read = (i: number) => (little ? b.readDoubleLE(i) : b.readDoubleBE(i));
  const lng = read(at), lat = read(at + 8);
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null;
}
