import { WORLD_SVG, type MapData } from "@/lib/geo";
import { MapExplorer } from "@/components/map/map-explorer";
import type { Way } from "@/lib/ways";

/** Dots by size, as [size, path]: a group of many places is a larger dot. Small ones last, so they stay on top. */
function sizes(dots: MapData["dots"]): [number, string][] {
  const by = new Map<number, string[]>();
  for (const [x, y, , n] of dots) {
    const k = n ? Math.round(10 + Math.log10(n) * 5) / 10 : 1;
    const at = by.get(k) ?? [];
    at.push(`M${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}h0`);
    by.set(k, at);
  }
  return [...by].sort((a, b) => b[0] - a[0]).map(([k, d]) => [k, d.join("")]);
}

/** The drawing by itself, for places too small to move a map in. */
export function StillMap({ map, label }: { map: MapData; label: string }) {
  const done = map.dots.filter((d) => d[2]).length;
  return (
    <svg viewBox={map.viewBox} preserveAspectRatio="xMidYMid meet" role="img" className="block h-full w-full"
      aria-label={map.dots.length ? `Map of ${label}: ${done} of ${map.dots.length} places done` : `Map of ${label}`}>
      <g strokeWidth={map.r / 5} strokeLinejoin="round">
        <use href={`${WORLD_SVG}#land`} fill="var(--land)" stroke="var(--st)" />
        {map.on.map((iso) => <use key={iso} href={`${WORLD_SVG}#${iso}`} fill="var(--vis)" stroke="var(--st)" />)}
      </g>
      {/* Dots of one size are one line of points with round ends: a circle each made these pages twice as heavy. */}
      <g fill="none" strokeLinecap="round">
        {sizes(map.dots.filter((d) => !d[2])).map(([k, d]) => (
          <g key={`o${k}`}>
            <path d={d} className="stroke-ring" strokeWidth={map.r * (1.7 * k + 0.385)} />
            <path d={d} className="stroke-card" strokeWidth={map.r * (1.7 * k - 0.385)} />
          </g>
        ))}
        {sizes(map.dots.filter((d) => d[2])).map(([k, d]) => (
          <g key={`d${k}`}>
            <path d={d} className="stroke-card" strokeWidth={map.r * (2 * k + 1 / 3)} />
            <path d={d} className="stroke-acc" strokeWidth={map.r * (2 * k - 1 / 3)} />
          </g>
        ))}
      </g>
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
    <MapExplorer key={`${listId}-${part ?? ""}-${fact ?? ""}-${way ?? ""}`} listId={listId} part={part} fact={fact} rev={count} shapes={shapes} way={way} saw={saw} bounds={map.bounds} all={map.all}
      label={label} className={className}>
      <StillMap map={map} label={label} />
    </MapExplorer>
  );
}
