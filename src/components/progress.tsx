import { hueVars, listLook, type ListLook } from "@/lib/categories";

/** Ring for a list on its way: middle category colour on the empty ring. */
export function Ring({ done, total, categoryKey, look, size = 44 }: { done: number; total: number; categoryKey: string | null; look?: ListLook | null; size?: number }) {
  const r = size / 2 - 3.5;
  const c = 2 * Math.PI * r;
  const p = total ? Math.min(done / total, 1) : 0;
  const mid = hueVars(listLook(categoryKey, look).hue).mid;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--rg)" strokeWidth="4" />
      {p > 0 && (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={mid} strokeWidth="4"
          strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} />
      )}
    </svg>
  );
}

/** Thin bar below a line of progress. */
export function Bar({ done, total }: { done: number; total: number }) {
  const p = total ? Math.min(done / total, 1) : 0;
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-off" aria-hidden>
      <div className="h-full rounded-full bg-acc" style={{ width: `${p * 100}%` }} />
    </div>
  );
}

/** Count large and crisp, the total small and grey. */
export function Count({ done, total }: { done: number; total: number }) {
  return (
    <span className="whitespace-nowrap">
      <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{done.toLocaleString("en")}</span>
      {total > 0 && <span className="ml-1 text-xs text-mut">of {total.toLocaleString("en")}</span>}
    </span>
  );
}
