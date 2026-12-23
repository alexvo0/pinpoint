import type { MapData } from "@/lib/geo";
import { MapExplorer } from "@/components/map/map-explorer";

/** The drawing alone, for where the map can't be moved. */
export function StillMap({ map, label }: { map: MapData; label: string }) {
  const done = map.dots.filter((d) => d[2]).length;
  return (
    <svg viewBox={map.viewBox} preserveAspectRatio="xMidYMid meet" role="img" className="block h-full w-full"
      aria-label={map.dots.length ? `Map of ${label}: ${done} of ${map.dots.length} places done` : `Map of ${label}`}>
      <g strokeWidth={map.r / 5} strokeLinejoin="round">
        {map.countries.map((c) => (
          <path key={c.iso} d={c.d} fill={c.on ? "var(--vis)" : "var(--land)"} stroke="var(--st)" />
        ))}
      </g>
      <g>
        {/* A group of many places is a larger dot. */}
        {map.dots.filter((d) => !d[2]).map(([x, y, , n], i) => (
          <circle key={`o${i}`} cx={x} cy={y} r={map.r * 0.85 * (n ? 1 + Math.log10(n) / 2 : 1)} className="fill-card stroke-ring" strokeWidth={map.r / 2.6} />
        ))}
        {map.dots.filter((d) => d[2]).map(([x, y, , n], i) => (
          <circle key={`d${i}`} cx={x} cy={y} r={map.r * (n ? 1 + Math.log10(n) / 2 : 1)} className="fill-acc stroke-card" strokeWidth={map.r / 3} />
        ))}
      </g>
    </svg>
  );
}

/**
 * A calm map for a list: grey land, violet for what you did, open dots for what is left.
 * This drawing comes with the page; the map you can move and tap (MapExplorer) takes its place once it has loaded.
 */
export function ListMap({ map, listId, part, done: count, shapes, label, className = "" }: {
  map: MapData; listId: string; part: string | null; done: number;
  /** A list of countries: the shapes themselves are the things. */
  shapes: boolean;
  label: string; className?: string;
}) {
  return (
    <MapExplorer key={`${listId}-${part ?? ""}`} listId={listId} part={part} rev={count} shapes={shapes} bounds={map.bounds}
      label={label} className={className}>
      <StillMap map={map} label={label} />
    </MapExplorer>
  );
}
