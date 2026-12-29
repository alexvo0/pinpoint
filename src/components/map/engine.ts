import * as maplibre from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, StyleSpecification } from "maplibre-gl";

/**
 * The map you can explore. Loaded on its own, after the page, by map-explorer.tsx.
 * Far out it shows our own country shapes (Natural Earth, public domain). From zoom 4 it adds water, roads and names
 * from OpenFreeMap (OpenStreetMap data, free for commercial use, no key; the credit must show). If those don't
 * load, our own shapes stay.
 */

/** lng, lat, how many done, how many, id when it is one thing, ISO code when it is a country. */
export type MapPoint = [number, number, number, number, string | null, string | null];
export type View = { west: number; south: number; east: number; north: number; cell: number; /** The whole list, as the map opens. */ home: boolean };
export type Hit = { ids: string[]; lng: number; lat: number };

const TILES = "https://tiles.openfreemap.org/planet";
const TILES_FROM = 4;

maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

const COLOURS = ["sea", "land", "st", "vis", "acc", "card", "ring", "ink", "mut", "tint", "tk", "cl", "nature-tint"] as const;
type Colours = Record<(typeof COLOURS)[number], string>;
const colours = (): Colours => {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(COLOURS.map((c) => [c, css.getPropertyValue(`--${c}`).trim()])) as Colours;
};
/** Names on the map are drawn with the app's own font, so no font files are fetched. */
const font = () => [getComputedStyle(document.documentElement).getPropertyValue("--font-geist").split(",")[0].replace(/["']/g, "").trim() || "sans-serif"];

type Shape = [iso: string, tiny: 0 | 1, polygons: number[][][]];
let shapes: Promise<Shape[]> | null = null;
/** Written by scripts/world/build-detail.mjs. */
const loadShapes = () => (shapes ??= fetch(new URL("./countries.json", import.meta.url)).then((r) => {
  if (!r.ok) throw new Error("No country shapes");
  return r.json() as Promise<Shape[]>;
}).catch((e) => { shapes = null; throw e; }));

const unpack = (flat: number[]) => {
  const ring: [number, number][] = [];
  for (let i = 0, x = 0, y = 0; i < flat.length; i += 2) ring.push([(x += flat[i]) / 40, (y += flat[i + 1]) / 40]);
  return ring;
};

const NAME: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];
const zoomed = (...stops: (number | ExpressionSpecification)[]): ExpressionSpecification =>
  ["interpolate", ["exponential", 1.5], ["zoom"], ...stops] as unknown as ExpressionSpecification;

/** Everything that comes from the tiles, in two parts: under the dots, and the names. */
function tileLayers(c: Colours): LayerSpecification[] {
  const src = { source: "tiles", minzoom: TILES_FROM } as const;
  const name = (id: string, classes: string[], minzoom: number, maxzoom: number, size: number, color: string): LayerSpecification => ({
    ...src, id, type: "symbol", "source-layer": "place", minzoom, maxzoom, filter: ["in", ["get", "class"], ["literal", classes]],
    layout: { "text-field": NAME, "text-font": font(), "text-size": size, "text-max-width": 8, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
    paint: { "text-color": color, "text-halo-color": c.land, "text-halo-width": 1.4 },
  });
  return [
    { ...src, id: "t-green", type: "fill", "source-layer": "landcover", minzoom: 7, filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]], paint: { "fill-color": c["nature-tint"], "fill-opacity": 0.45 } },
    { ...src, id: "t-park", type: "fill", "source-layer": "park", minzoom: 7, filter: ["==", ["get", "class"], "national_park"], paint: { "fill-color": c["nature-tint"], "fill-opacity": 0.4 } },
    { ...src, id: "t-water", type: "fill", "source-layer": "water", paint: { "fill-color": c.sea } },
    { ...src, id: "t-river", type: "line", "source-layer": "waterway", minzoom: 9, paint: { "line-color": c.sea, "line-width": zoomed(9, 1, 16, 5) } },
    { ...src, id: "t-building", type: "fill", "source-layer": "building", minzoom: 14, paint: { "fill-color": c.cl, "fill-opacity": 0.55 } },
    { ...src, id: "t-street", type: "line", "source-layer": "transportation", minzoom: 12, filter: ["in", ["get", "class"], ["literal", ["minor", "service", "tertiary"]]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.cl, "line-width": zoomed(12, 0.5, 17, 7) } },
    { ...src, id: "t-rail", type: "line", "source-layer": "transportation", minzoom: 11, filter: ["==", ["get", "class"], "rail"], paint: { "line-color": c.st, "line-width": 1, "line-dasharray": [3, 2] } },
    { ...src, id: "t-road", type: "line", "source-layer": "transportation", minzoom: 6, filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary"]]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.st, "line-width": zoomed(6, 0.4, 10, 1.4, 17, 11) } },
    { ...src, id: "t-border", type: "line", "source-layer": "boundary", minzoom: 6, filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": c.ring, "line-width": 1, "line-opacity": 0.7 } },
    { ...src, id: "t-street-name", type: "symbol", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": NAME, "text-font": font(), "text-size": 11 }, paint: { "text-color": c.mut, "text-halo-color": c.land, "text-halo-width": 1.4 } },
    name("t-suburb", ["suburb", "quarter", "neighbourhood"], 12, 16, 11, c.mut),
    name("t-village", ["village", "hamlet"], 11, 16, 12, c.mut),
    name("t-town", ["town"], 8, 15, 12, c.mut),
    name("t-city", ["city"], 5, 14, 13, c.ink),
    name("t-country", ["country"], TILES_FROM, 7, 12, c.ink),
  ];
}

export async function createMap(el: HTMLElement, o: {
  bounds: [number, number, number, number]; shapes: boolean; label: string;
  /** A finger on the page's own map scrolls the page; two fingers move the map. */
  twoFingers: boolean;
  /** Always as close as its places allow. For the map in Explore, which shows one list after the other. */
  close?: boolean;
  onMove: () => void; onView: (v: View) => void; onHit: (h: Hit | null) => void; onTiles: () => void;
}) {
  const land = await loadShapes();
  let c = colours(), points: MapPoint[] = [], picked: string[] = [], hearts = new Set<string>(), tiles = false, whole = false;
  const tiny = new Set(land.filter((l) => l[1]).map((l) => l[0]));
  const shaped = new Set(land.map((l) => l[0]));

  const done: ExpressionSpecification = [">", ["get", "d"], 0], all: ExpressionSpecification = [">=", ["get", "d"], ["get", "n"]];
  const layers = (): LayerSpecification[] => [
    // Close by, the tiles draw the coast: all that isn't water is land.
    { id: "sea", type: "background", paint: { "background-color": tiles ? ["step", ["zoom"], c.sea, 6, c.land] : c.sea } },
    { id: "land", type: "fill", source: "land", paint: { "fill-color": c.land, "fill-opacity": tiles ? ["step", ["zoom"], 1, 7, 0] : 1 } },
    { id: "country", type: "fill", source: "land", filter: ["in", ["get", "iso"], ["literal", o.shapes ? points.filter((p) => p[2]).map((p) => p[5] ?? "") : []]], paint: { "fill-color": c.vis, "fill-opacity": tiles ? ["interpolate", ["linear"], ["zoom"], 6, 1, 8, 0.25] : 1 } },
    ...(tiles ? tileLayers(c).filter((l) => l.type !== "symbol") : []),
    { id: "borders", type: "line", source: "land", ...(tiles && { maxzoom: 6 }), layout: { "line-join": "round" }, paint: { "line-color": c.st, "line-width": 0.8 } },
    { id: "picked-country", type: "line", source: "land", filter: ["in", ["get", "iso"], ["literal", points.filter((p) => p[5] && picked.includes(p[4]!)).map((p) => p[5]!)]], layout: { "line-join": "round" }, paint: { "line-color": c.acc, "line-width": 2 } },
    ...(tiles ? tileLayers(c).filter((l) => l.type === "symbol") : []),
    { id: "picked", type: "circle", source: "points", filter: ["in", ["get", "id"], ["literal", picked]], paint: { "circle-radius": radius(6), "circle-color": c.acc, "circle-opacity": 0.25 } },
    { id: "dots", type: "circle", source: "points", filter: ["==", ["get", "n"], 1], layout: { "circle-sort-key": ["get", "d"] },
      paint: { "circle-radius": dots(), "circle-color": ["case", done, c.acc, c.ring], "circle-stroke-color": c.card, "circle-stroke-width": ["case", done, 2, 1] } },
    { id: "groups", type: "circle", source: "points", filter: [">", ["get", "n"], 1], layout: { "circle-sort-key": ["get", "n"] },
      paint: { "circle-radius": ["+", 8, ["*", 3.6, ["log10", ["get", "n"]]]], "circle-color": ["case", all, c.acc, done, c.tint, c.card], "circle-stroke-color": ["case", done, c.acc, c.ring], "circle-stroke-width": 1.5 } },
    { id: "counts", type: "symbol", source: "points", filter: [">", ["get", "n"], 1],
      layout: { "text-field": ["get", "t"], "text-font": font(), "text-size": 11.5, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": ["case", all, "#fff", done, c.tk, c.ink] } },
    { id: "hearts", type: "symbol", source: "hearts", layout: { "icon-image": heartName(), "icon-size": zoomed(8, 0.65, 12, 1), "icon-allow-overlap": true, "icon-ignore-placement": true } },
  ];
  /** The heart is drawn here, once per look, so there is no picture to fetch. */
  function heartName() { return `heart ${c.acc} ${c.card}`; }
  function heart(): ImageData {
    const size = 28, by = 2, el = document.createElement("canvas");
    el.width = el.height = size * by;
    const x = el.getContext("2d")!;
    x.scale(by, by);
    x.beginPath(); x.arc(14, 14, 12.5, 0, 7); x.fillStyle = c.acc; x.fill();
    x.lineWidth = 2; x.strokeStyle = "#fff"; x.stroke();
    x.translate(6.75, 7.2); x.scale(14.5 / 256, 14.5 / 256);
    x.fillStyle = c.card;
    x.fill(new Path2D("M240,102c0,70-103.79,126.66-108.21,129a8,8,0,0,1-7.58,0C119.79,228.66,16,172,16,102A62.07,62.07,0,0,1,78,40c20.65,0,38.73,8.88,50,23.89C139.27,48.88,157.35,40,178,40A62.07,62.07,0,0,1,240,102Z"));
    return x.getImageData(0, 0, el.width, el.height);
  }
  /** Saved for later and not ticked. Countries too, which have a shape and no dot. */
  const saved = (): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: points.filter((p) => p[4] && !p[2] && hearts.has(p[4])).map(([lng, lat, d, n, id]) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties: { d, n, id } })),
  });
  /** Small when a long list is seen from far, larger as you come closer. */
  function radius(extra = 0): ExpressionSpecification {
    const n = points.length, r = n < 40 ? 6 : n < 300 ? 4.5 : 3;
    return zoomed(1, r + extra, 8, Math.max(r, 6.5) + extra, 14, 8 + extra);
  }
  /** Your own stand out: larger, with a white ring. What is still open is only a small grey dot. */
  function dots(): ExpressionSpecification {
    const n = points.length, r = n < 40 ? 6 : n < 300 ? 4.5 : 3;
    const at = (size: number): ExpressionSpecification => ["case", done, size + 1, size * 0.65];
    return zoomed(1, at(r), 8, at(Math.max(r, 6.5)), 14, at(8));
  }
  const collection = (): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: points.filter((p) => !o.shapes || !p[5] || !shaped.has(p[5]) || tiny.has(p[5])).map(([lng, lat, d, n, id]) => ({
      type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] },
      properties: { d, n, id: id ?? "", t: n >= 1000 ? `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(".0", "")}k` : String(n) },
    })),
  });
  const landData: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: land.map(([iso, , polys]) => ({
      type: "Feature", properties: { iso }, geometry: { type: "MultiPolygon", coordinates: polys.map((rings) => rings.map(unpack)) },
    })),
  };
  const style = (): StyleSpecification => ({
    version: 8,
    sources: {
      land: { type: "geojson", data: landData, tolerance: 0.2 }, points: { type: "geojson", data: collection() }, hearts: { type: "geojson", data: saved() },
      ...(tiles && { tiles: { type: "vector", url: TILES } }),
    },
    layers: layers(),
  });

  let [w, s, e, n] = o.bounds;
  const map = new maplibre.Map({
    container: el, style: style(), bounds: [[w, s], [e, n]], fitBoundsOptions: { padding: 0 },
    attributionControl: false, renderWorldCopies: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    minZoom: -1, maxZoom: 18, fadeDuration: 0, cooperativeGestures: o.twoFingers,
    locale: {
      "Map.Title": `Map of ${o.label}`,
      "CooperativeGesturesHandler.MobileHelpText": "Use two fingers to move the map",
    },
  });
  map.on("styleimagemissing", (ev) => { if (ev.id === heartName() && !map.hasImage(ev.id)) map.addImage(ev.id, heart(), { pixelRatio: 2 }); });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  // There before a layer asks for it: added later, only some of the places get it.
  const addHeart = () => { if (hearts.size && !map.hasImage(heartName())) map.addImage(heartName(), heart(), { pixelRatio: 2 }); };
  const redraw = () => { addHeart(); map.setStyle(style(), { diff: true }); };

  let homing = true;
  const view = () => {
    const b = map.getBounds();
    // A group gets about 68 px. Whole zoom steps, so groups keep still while you drag.
    const cell = (68 / (512 * 2 ** Math.round(map.getZoom()))) * 1000;
    const mx = (b.getEast() - b.getWest()) * 0.15, my = (b.getNorth() - b.getSouth()) * 0.15;
    const atHome = homing;
    homing = false;
    o.onView({ home: atHome, west: b.getWest() - mx, south: b.getSouth() - my, east: b.getEast() + mx, north: b.getNorth() + my, cell });
    // The names and streets are asked for only once someone comes close enough.
    if (!tiles && map.getZoom() >= TILES_FROM) void addTiles();
  };
  let asked = false;
  const addTiles = async () => {
    if (asked) return;
    asked = true;
    // Asked for by hand first: without an answer, our own shapes must stay as they are.
    const ok = await fetch(TILES).then((r) => r.ok, () => false);
    if (!ok) { setTimeout(() => { asked = false; }, 30_000); return; }
    if (gone) return;
    tiles = true;
    redraw();
    o.onTiles();
  };
  let gone = false;
  /** A list inside one city or region opens on its own places; the drawing on the page can't come that close. */
  const fit = (duration: number) => {
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const close = whole && points.length > (o.close ? 0 : 1) && !o.shapes && (o.close || (box[2] - box[0] < 4 && box[3] - box[1] < 3));
    homing = true;
    if (close) map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: o.close ? 44 : 56, maxZoom: 14, duration });
    else map.fitBounds([[w, s], [e, n]], { padding: 0, duration });
  };
  const ready = new Promise<void>((res) => map.once("load", () => { view(); res(); }));
  map.on("move", o.onMove);
  map.on("moveend", view);
  map.on("error", (ev) => console.warn("Map:", ev.error?.message));

  const at = (p: maplibre.Point, slack: number) => {
    const box: [maplibre.PointLike, maplibre.PointLike] = [[p.x - slack, p.y - slack], [p.x + slack, p.y + slack]];
    const away = (f: maplibre.MapGeoJSONFeature) => {
      const q = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
      return Math.hypot(q.x - p.x, q.y - p.y);
    };
    return map.queryRenderedFeatures(box, { layers: ["hearts", "dots", "groups"] }).map((f) => ({ f, d: away(f) })).sort((a, b) => a.d - b.d);
  };
  const countryAt = (p: maplibre.Point) => {
    if (!o.shapes) return undefined;
    const iso = map.queryRenderedFeatures(p, { layers: ["land"] })[0]?.properties.iso as string | undefined;
    return iso ? points.find((x) => x[5] === iso) : undefined;
  };
  map.on("click", (ev) => {
    const coarse = matchMedia("(pointer: coarse)").matches;
    const near = at(ev.point, coarse ? 16 : 6), first = near[0];
    if (first) {
      const [lng, lat] = (first.f.geometry as GeoJSON.Point).coordinates;
      if (first.f.properties.n > 1) {
        o.onHit(null);
        // Straight to where the group falls apart.
        map.easeTo({ center: [lng, lat], zoom: Math.min(map.getZoom() + 2.2, 18) });
        return;
      }
      // Things on the same spot (four races on one circuit) open together.
      const q = map.project([lng, lat]);
      const same = near.filter(({ f }) => {
        const z = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
        return f.properties.n === 1 && Math.hypot(z.x - q.x, z.y - q.y) < 3;
      });
      const spots = same.map(({ f }) => (f.geometry as GeoJSON.Point).coordinates);
      if (map.getZoom() < 14 && spots.some((c) => Math.hypot(c[0] - lng, c[1] - lat) > 0.0005)) {
        // They only look like one spot from this far.
        o.onHit(null);
        map.easeTo({ center: [lng, lat], zoom: Math.min(map.getZoom() + 3, 15) });
        return;
      }
      o.onHit({ ids: [...new Set(same.map(({ f }) => String(f.properties.id)))].slice(0, 20), lng, lat });
      return;
    }
    const country = countryAt(ev.point);
    o.onHit(country ? { ids: [country[4]!], lng: ev.lngLat.lng, lat: ev.lngLat.lat } : null);
  });
  map.on("mousemove", (ev) => {
    map.getCanvas().style.cursor = at(ev.point, 6).length || countryAt(ev.point) ? "pointer" : "";
  });

  const dark = matchMedia("(prefers-color-scheme: dark)");
  const recolour = () => { c = colours(); redraw(); };
  dark.addEventListener("change", recolour);
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  return {
    ready,
    setPoints(p: MapPoint[], all: boolean) {
      points = p; whole = all;
      map.getSource<GeoJSONSource>("points")?.setData(collection());
      map.getSource<GeoJSONSource>("hearts")?.setData(saved());
      redraw();
    },
    /** Another list on the same map: the next points belong to it. */
    setList(l: { bounds: [number, number, number, number]; shapes: boolean }) { [w, s, e, n] = l.bounds; o.shapes = l.shapes; },
    /** What is saved for later, by id. */
    setHearts(ids: string[]) { hearts = new Set(ids); addHeart(); map.getSource<GeoJSONSource>("hearts")?.setData(saved()); redraw(); },
    setPicked(ids: string[]) { picked = ids; redraw(); },
    setTwoFingers(on: boolean) { if (on) map.cooperativeGestures.enable(); else map.cooperativeGestures.disable(); },
    zoom(by: 1 | -1) { map.easeTo({ zoom: map.getZoom() + by, duration: still() ? 0 : 250 }); },
    /** Back to how it opened. */
    fit(jump = false) { fit(jump || still() ? 0 : 500); },
    /** To another view of it, such as the whole list. */
    show([w, s, e, n]: [number, number, number, number]) { map.fitBounds([[w, s], [e, n]], { padding: 0, duration: still() ? 0 : 500 }); },
    resize() { map.resize(); },
    /** Where a place is, in px from the top left of the map. */
    project(lng: number, lat: number) { return map.project([lng, lat]); },
    /** The spot in the middle of the map. */
    center() { const c = map.getCenter(); return { lng: c.lng, lat: c.lat }; },
    /** With this spot in the middle, close enough to see streets. */
    go(lng: number, lat: number, zoom?: number) { map.easeTo({ center: [lng, lat], zoom: zoom ?? Math.max(map.getZoom(), 15), duration: still() ? 0 : 500 }); },
    destroy() { gone = true; dark.removeEventListener("change", recolour); map.remove(); },
  };
}
export type Engine = Awaited<ReturnType<typeof createMap>>;
