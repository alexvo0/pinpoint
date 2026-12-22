// Builds src/components/map/countries.json: the country shapes under the explorable map, finer than world-paths.json.
// Source: Natural Earth 1:50m countries (public domain), ne_50m_admin_0_countries.geojson from
// https://github.com/nvkelso/natural-earth-vector (3 MB, so not kept here).
// Run: node scripts/world/build-detail.mjs path/to/ne_50m_admin_0_countries.geojson
import { readFileSync, writeFileSync } from "node:fs";

const src = JSON.parse(readFileSync(process.argv[2], "utf8"));
// One country: [ISO code, tiny, polygons]. A ring is one flat array: x, y in steps of 1/40 degree, each from the point before.
const STEP = 40;
const out = [];
for (const f of src.features) {
  const iso = [f.properties.ISO_A2_EH, f.properties.ISO_A2].find((v) => /^[A-Z]{2}$/.test(v)) ?? "";
  if (f.properties.NAME === "Antarctica") continue;
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  let area = 0;
  const shapes = polys.map((rings) => rings.map((ring, i) => {
    const flat = [];
    let px = 0, py = 0;
    for (const [lng, lat] of ring) {
      const x = Math.round(lng * STEP), y = Math.round(lat * STEP);
      if (flat.length && x === px && y === py) continue;
      flat.push(x - px, y - py);
      px = x; py = y;
    }
    if (i === 0) area += Math.abs(ring.reduce((a, [x, y], j) => { const n = ring[(j + 1) % ring.length]; return a + x * n[1] - n[0] * y; }, 0)) / 2;
    return flat;
  }).filter((flat) => flat.length >= 8)).filter((rings) => rings.length);
  // tiny: too small to see or tap on a world map (under about 1.2 square degrees), so it gets a dot as well.
  if (shapes.length) out.push([iso, area < 1.2 ? 1 : 0, shapes]);
}
writeFileSync(new URL("../../src/components/map/countries.json", import.meta.url), JSON.stringify(out));
console.log(out.length, "countries,", out.filter((c) => c[1]).length, "tiny");
