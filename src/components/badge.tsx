import { useId } from "react";
import { CategoryIcon } from "@/components/icon";
import { hueVars, listLook, type ListLook } from "@/lib/categories";

const at = (a: number, r: number) => `${(50 + r * Math.sin(a)).toFixed(2)} ${(50 - r * Math.cos(a)).toFixed(2)}`;
const DIAMOND = { x: 17, y: 17, width: 66, height: 66, rx: 21, transform: "rotate(45 50 50)" };

/**
 * The badge of a short list on its way: the diamond in as many pieces as there are things, one filled per thing
 * (Alex, 29 Dec 2026). Complete, it is the diamond of a finished list (`Badge`, profile/pins.tsx). In the middle its icon, or `text`.
 */
export function PieceBadge({ done, total, categoryKey, look, size = 46, text }: { done: number; total: number; categoryKey: string | null; look?: ListLook | null; size?: number; /** Stands in the middle instead of the icon. */ text?: string }) {
  const id = useId(), l = listLook(categoryKey, look), v = hueVars(l.hue), full = done >= total;
  return (
    <span aria-hidden data-badge className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size, color: full ? "#fff" : v.deep }}>
      <svg viewBox="5 5 90 90" width={size} height={size} className="absolute inset-0">
        <defs>
          <clipPath id={id}><rect {...DIAMOND} /></clipPath>
          {full && <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: `color-mix(in srgb, ${v.mid} 55%, #fff)` }} /><stop offset=".48" style={{ stopColor: v.mid }} /><stop offset="1" style={{ stopColor: `color-mix(in srgb, ${v.mid} 62%, #20244a)` }} />
          </linearGradient>}
        </defs>
        {full ? (
          <><rect {...DIAMOND} fill={`url(#${id}g)`} /><rect x="20" y="20" width="60" height="60" rx="18" transform="rotate(45 50 50)" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="3.5" /></>
        ) : (
          <>
            <g clipPath={`url(#${id})`}>
              {Array.from({ length: total }, (_, i) => {
                const a = (i / total) * 2 * Math.PI, b = ((i + 1) / total) * 2 * Math.PI;
                // Via points in between, or a piece of half the diamond would be cut straight.
                return <path key={i} d={`M50 50L${[0, 1, 2, 3, 4].map((k) => at(a + ((b - a) * k) / 4, 90)).join("L")}Z`} style={{ fill: i < done ? v.mid : "var(--rg)", stroke: "var(--card)", strokeWidth: 3.5 }} />;
              })}
            </g>
            <circle cx="50" cy="50" r="20" style={{ fill: "var(--card)" }} />
          </>
        )}
      </svg>
      <span className="relative">{text === undefined ? <CategoryIcon name={l.icon} size={Math.round(size * (full ? 0.38 : 0.28))} weight={full ? "fill" : "duotone"} />
        : <span className={`font-display font-semibold leading-none tracking-[-0.04em] ${full ? "" : "text-ink"}`} style={{ fontSize: Math.round(size * (text.length > 1 ? 0.27 : 0.32)) }}>{text}</span>}</span>
    </span>
  );
}
