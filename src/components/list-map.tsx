import type { MapData } from "@/lib/geo";

/** A calm map for a list: grey land, violet for what you did, open dots for what is left. */
export function ListMap({ map, label, className = "" }: { map: MapData; label: string; className?: string }) {
  const done = map.dots.filter((d) => d[2]).length;
  return (
    <figure className={`overflow-hidden rounded-map border border-cl bg-[var(--sea)] ${className}`}>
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
    </figure>
  );
}
