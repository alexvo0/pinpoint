import { WORLD_SVG, type MapData } from "@/lib/geo";
import { MapExplorer } from "@/components/map/map-explorer";
import type { Way } from "@/lib/ways";

/** Dots by size, as [size, path]: a group of many places is a larger dot. Small ones last, so they stay on top. */
function sizes(dots: MapData["dots"], r: number): [number, string][] {
  // As exact as shows: a map of one city is small on the square of the world.
  const f = 10 ** Math.max(1, Math.ceil(-Math.log10(r)) + 1), at10 = (n: number) => Math.round(n * f) / f;
  const by = new Map<number, string[]>();
  for (const [x, y, , n] of dots) {
    const k = n ? Math.round(10 + Math.log10(n) * 5) / 10 : 1;
    const at = by.get(k) ?? [];
    at.push(`M${at10(x)} ${at10(y)}h0`);
    by.set(k, at);
  }
  return [...by].sort((a, b) => b[0] - a[0]).map(([k, d]) => [k, d.join("")]);
}

/** The drawing by itself, for places too small to move a map in. */
export function StillMap({ map, label, spills = false }: { map: MapData; label: string; /** Goes on past its own frame, in a box that is another shape and cuts it off. */ spills?: boolean }) {
  const done = map.own?.length ?? map.dots.filter((d) => d[2]).length;
  return (
    <svg viewBox={map.viewBox} preserveAspectRatio="xMidYMid meet" role="img" className={`block h-full w-full ${spills ? "overflow-visible" : ""}`}
      aria-label={map.own ? `Map of ${label}: ${done} done` : map.dots.length ? `Map of ${label}: ${done} of ${map.dots.length} places done` : `Map of ${label}`}>
      <g strokeWidth={map.r / 5} strokeLinejoin="round">
        <use href={`${WORLD_SVG}#land`} fill="var(--land)" stroke="var(--st)" />
        {map.on.map((iso) => <use key={iso} href={`${WORLD_SVG}#${iso}`} fill="var(--vis)" stroke="var(--st)" />)}
      </g>
      {/* Dots of one size are one line of points with round ends: a circle each made these pages twice as heavy. */}
      <g fill="none" strokeLinecap="round">
        {sizes(map.dots.filter((d) => !d[2]), map.r).map(([k, d]) => (
          <g key={`o${k}`}>
            <path d={d} className="stroke-ring" strokeWidth={map.r * (2.2 * k - 1.15)} />
          </g>
        ))}
        {sizes(map.dots.filter((d) => d[2]), map.r).map(([k, d]) => (
          <g key={`d${k}`}>
            <path d={d} className="stroke-card" strokeWidth={map.r * (2 * k + 3.7)} />
            <path d={d} className="stroke-acc" strokeWidth={map.r * (2 * k + 2)} />
          </g>
        ))}
      </g>
      {map.numbers?.map(([x, y, n]) => (
        <g key={`${x},${y}`}>
          <circle cx={x} cy={y} r={map.r * (3.2 + Math.log10(n) * 1.1)} className="fill-acc stroke-card" strokeWidth={map.r * 0.7} />
          <text x={x} y={y} dy="0.36em" textAnchor="middle" fontSize={map.r * 4.3} className="fill-card">{n}</text>
        </g>
      ))}
    </svg>
  );
}

/**
 * A calm map for a list: grey land, violet for what you did, open dots for what is left.
 * This drawing comes with the page; the map you can move and tap (MapExplorer) takes its place once it has loaded.
 */
export function ListMap({ map, listId, part, fact = null, done: count, shapes, way = null, saw = null, label, className = "" }: {
  map: MapData; listId: string; part: string | null; /** A part by a fact. */ fact?: string | null; done: number;
  /** A list of countries: the shapes themselves are the things. */
  shapes: boolean; /** What somebody tracks here, for the ticks in the pop-up. */ way?: Way | null; /** What a tick says they saw. */ saw?: string | null;
  label: string; className?: string;
}) {
  return (
    <MapExplorer key={`${listId}-${part ?? ""}-${fact ?? ""}-${way ?? ""}`} listId={listId} part={part} fact={fact} rev={count} shapes={shapes} way={way} saw={saw} bounds={map.bounds} all={map.all} own={map.own} filed={map.filed}
      label={label} className={className}>
      <StillMap map={map} label={label} spills />
    </MapExplorer>
  );
}
