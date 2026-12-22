// Builds src/lib/world-paths.json: [path, minX, minY, maxX, maxY] per country (ISO alpha-2), Web Mercator on a 1000 x 1000 square.
// Source: Natural Earth 1:110m countries (public domain), as countries-110m.json beside this script.
// Run: node scripts/world/build.mjs
import { readFileSync, writeFileSync } from "node:fs";

const src = JSON.parse(readFileSync(new URL("./countries-110m.json", import.meta.url)));
const MAXLAT = 82;
export const project = (lng, lat) => {
  const φ = (Math.max(-MAXLAT, Math.min(MAXLAT, lat)) * Math.PI) / 180;
  return [((lng + 180) / 360) * 1000, ((1 - Math.log(Math.tan(Math.PI / 4 + φ / 2)) / Math.PI) / 2) * 1000];
};
const r = (v) => Math.round(v * 10) / 10;
let bb;
const ring = (pts) => {
  let d = "", last = "";
  for (const [lng, lat] of pts) {
    const [x, y] = project(lng, lat);
    bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)];
    const p = `${r(x)} ${r(y)}`;
    if (p === last) continue;
    d += (d ? "L" : "M") + p;
    last = p;
  }
  return d + "Z";
};
const out = {};
for (const f of src.features) {
  const iso = f.properties.iso;
  if (!iso || iso === "-99" || f.properties.name === "Antarctica") continue;
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  bb = out[iso] ? out[iso].slice(1) : [Infinity, Infinity, -Infinity, -Infinity];
  const d = (out[iso]?.[0] ?? "") + polys.map((p) => p.map(ring).join("")).join("");
  out[iso] = [d, ...bb.map(r)];
}
writeFileSync(new URL("../../src/lib/world-paths.json", import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, "countries");
