import { countWord, hueVars, listLook, type ListLook } from "@/lib/categories";
import { PieceBadge } from "@/components/badge";
import { isShort, showsTotal, type TotalRule } from "@/lib/total";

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

const FACE = "font-display font-semibold leading-none tracking-[-0.04em]";

/**
 * The number at the end of a row. With a total: in a ring that shows how far you are, and <OfTotal> says the total below the name.
 * Without one: in a very thin grey line that is always whole, so it never looks like progress.
 */
export function CountRing({ done, total, rule, categoryKey, look }: { done?: number; total: number; rule: TotalRule; categoryKey: string | null; look?: ListLook | null }) {
  const text = done?.toLocaleString("en") ?? "";
  const size = text.length > 5 ? "text-[10px]" : text.length > 3 ? "text-[12px]" : "text-base";
  if (done !== undefined && !showsTotal({ done, total }, rule)) {
    return (
      <span aria-hidden className="grid size-[46px] shrink-0 place-items-center">
        <span className={`grid size-10 place-items-center rounded-full border border-mut/45 ${FACE} ${size} ${done ? "" : "text-mut"}`}>{text}</span>
      </span>
    );
  }
  // A short list can be finished: its badge, with the number in it, in place of the ring.
  if (done !== undefined && isShort({ done, total }, rule)) return <PieceBadge done={done} total={total} categoryKey={categoryKey} look={look} size={52} text={text} />;
  return (
    <span aria-hidden className="relative inline-grid shrink-0 place-items-center">
      <Ring done={done ?? 0} total={total} categoryKey={categoryKey} look={look} size={46} />
      <span className={`absolute ${FACE} ${size}`}>{text}</span>
    </span>
  );
}

/** "of 197 visited", small and grey below the name of a list, beside a <CountRing>. Without a total only the note, if there is one. */
export function OfTotal({ done, total, rule, categoryKey, word: own, note = "" }: { done: number; total: number; rule: TotalRule; categoryKey: string | null; /** Of the list itself, see countWord(). */ word?: string | null; note?: string }) {
  const word = countWord(categoryKey, own), n = done.toLocaleString("en");
  if (showsTotal({ done, total }, rule)) {
    return <span className="block text-sm font-normal text-mut"><span className="sr-only">{n} </span>of {total.toLocaleString("en")} {word}{note}</span>;
  }
  const rest = note.replace(/^(, | · )/, "");
  return <><span className="sr-only">{n} {word}</span>{rest && <span className="block text-sm font-normal text-mut">{rest}</span>}</>;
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

/** Count large and crisp, the total small and grey, with the word for what a tick means. */
export function Count({ done, total, rule, categoryKey, word }: { done: number; total: number; rule: TotalRule; categoryKey: string | null; /** Of the list itself, see countWord(). */ word?: string | null }) {
  const goal = total > 0 && showsTotal({ done, total }, rule);
  return (
    <span className="whitespace-nowrap">
      <span className="font-display text-[44px] font-bold leading-none tracking-[-0.05em]">{done.toLocaleString("en")}</span>
      {total > 0 && <span className="ml-1.5 text-mut">{goal && `of ${total.toLocaleString("en")} `}{countWord(categoryKey, word)}</span>}
    </span>
  );
}
