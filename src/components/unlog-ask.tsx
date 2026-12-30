"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Check } from "@phosphor-icons/react";
import type { LogToGo } from "@/app/details/logs/route";
import { Sheet } from "@/components/profile/sheet";
import { RatingStars } from "@/components/rating";
import { logDate, logLines } from "@/lib/log-lines";
import { TOOK_PART, WATCHED } from "@/lib/venues";
import type { Way } from "@/lib/ways";

type Asked = {
  id: string; name: string; /** Ticked already: the visit the pencil was about. */ log?: string;
  /** On a list of venues: only visits for that. */ saw?: string | null; way?: Way | null;
  /** What goes, and whether that is all there is here. */ onRemove: (logs: LogToGo[], all: boolean) => void;
};
let show: ((of: Asked) => void) | null = null;
/** Asks before a log goes, and which one when there are several visits (Alex, 30 Dec 2026). */
export const askUnlog = (of: Asked) => show?.(of);

/** The one pop-up for it. It hangs on the layout, because a row can leave the list while it is open. */
export function UnlogHost() {
  const path = usePathname(), [at, setAt] = useState<(Asked & { path: string }) | null>(null);
  useEffect(() => {
    const mine = (of: Asked) => setAt({ ...of, path });
    show = mine;
    return () => { if (show === mine) show = null; };
  }, [path]);
  if (at && at.path !== path) setAt(null);
  return at && <UnlogAsk key={at.id} {...at} onClose={() => setAt(null)} />;
}

const read = ({ id, saw, way }: Asked) => fetch("/details/logs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, saw, way }), cache: "no-store" })
  .then((r) => (r.ok ? r.json() as Promise<LogToGo[]> : null)).catch(() => null);
const pics = (n: number) => (n === 1 ? "photo" : `${n} photos`);
/** The only thing Undo can't bring back. */
const Lost = ({ n }: { n: number }) => (n > 0 ? <p className="px-1 pt-3 text-sm text-mut">Your {pics(n)} can&rsquo;t come back</p> : null);

function UnlogAsk({ onClose, ...of }: Asked & { onClose: () => void }) {
  const { name, log, way, onRemove } = of;
  const [logs, setLogs] = useState<LogToGo[] | "failed" | null>(null), [on, setOn] = useState<string[]>(log ? [log] : []), [again, setAgain] = useState(0);
  // Asked once per opening: what it is about doesn't change while it is open.
  const [first] = useState(of);
  useEffect(() => { let gone = false; void read(first).then((l) => { if (!gone) setLogs(l ?? "failed"); }); return () => { gone = true; }; }, [first, again]);
  const go = (which: LogToGo[], all: boolean) => (e: MouseEvent<HTMLElement>) => { e.currentTarget.closest("dialog")?.close(); onRemove(which, all); };
  const title = way === "spotted" ? "Not spotted?" : way === "driven" ? "Not driven?" : "Remove your log?";
  if (logs === "failed") return <Sheet title={title} sub={name} onClose={onClose}><p className="flex min-h-14 items-center justify-between gap-3 px-1 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => { setLogs(null); setAgain(again + 1); }} className="min-h-11 font-medium text-acc">Try again</button></p></Sheet>;
  if (!logs) return <Sheet title={title} sub={name} onClose={onClose}><div role="status" aria-label="Loading" className="mb-1 h-32 animate-pulse rounded-card bg-segb/60" /></Sheet>;
  if (logs.length < 2) return (
    <Sheet title={title} sub={name} onClose={onClose}>
      {logs[0] && <Whole l={logs[0]} />}
      <Lost n={logs[0]?.photos ?? 0} />
      <Remove onClick={go(logs, true)}>Remove</Remove>
    </Sheet>
  );
  const chosen = logs.filter((l) => on.includes(l.id)), all = chosen.length === logs.length;
  return (
    <Sheet title="Remove which visits?" sub={name} onClose={onClose}>
      <ul className="overflow-hidden rounded-card bg-card">
        {logs.map((l) => <Choose key={l.id} on={on.includes(l.id)} onClick={() => setOn(on.includes(l.id) ? on.filter((x) => x !== l.id) : [...on, l.id])}><Visit l={l} /></Choose>)}
        <Choose on={all} onClick={() => setOn(all ? [] : logs.map((l) => l.id))}><span className="flex-1 font-medium">{logs.length === 2 ? "Both visits" : `All ${logs.length} visits`}</span></Choose>
      </ul>
      <Lost n={chosen.reduce((n, l) => n + l.photos, 0)} />
      <Remove disabled={!chosen.length} onClick={go(chosen, all)}>{chosen.length ? `Remove ${chosen.length} ${chosen.length > 1 ? "visits" : "visit"}` : "Remove"}</Remove>
    </Sheet>
  );
}

/** Stays in sight below a long line of visits. */
const Remove = ({ children, ...rest }: { children: ReactNode; disabled?: boolean; onClick: (e: MouseEvent<HTMLElement>) => void }) => (
  <div className="sticky bottom-0 pb-1 pt-3"><button type="button" {...rest} className="flex min-h-12 w-full items-center justify-center rounded-button bg-bad font-semibold text-card disabled:bg-rg disabled:text-mut">{children}</button></div>
);
const Choose = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <button type="button" role="checkbox" aria-checked={on} onClick={onClick} className="flex min-h-[58px] w-full items-center gap-3 px-4 py-2 text-left">
      {children}<span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-bad bg-bad text-card" : "border-ring text-transparent"}`}><Check size={15} weight="bold" /></span>
    </button>
  </li>
);
/** What the list itself says already is left out. */
const linesOf = (l: LogToGo) => logLines({ ...l, fields: { ...l.fields, saw: Array.isArray(l.fields.saw) ? l.fields.saw.filter((s) => s !== TOOK_PART && s !== WATCHED) : [] } });
/* Signed links of an hour: nothing for next/image to keep. */
/* eslint-disable @next/next/no-img-element */
function Visit({ l }: { l: LogToGo }) {
  const small = [l.note, ...linesOf(l)].filter(Boolean).join(" \u00b7 ");
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2.5"><span className="font-medium">{logDate(l) || "No date"}</span>{l.rating ? <RatingStars value={l.rating} /> : null}</span>
        {small && <span className="block truncate text-sm text-mut">{small}</span>}
      </span>
      {l.pictures[0] && <span className="relative shrink-0"><img src={l.pictures[0]} alt={l.photos > 1 ? `${l.photos} photos` : "1 photo"} className="size-10 rounded-[10px] object-cover" />
        {l.photos > 1 && <span aria-hidden className="absolute -bottom-1 -right-1 rounded-full bg-ink px-1.5 text-[11px] font-semibold text-card">{l.photos}</span>}</span>}
    </>
  );
}
function Whole({ l }: { l: LogToGo }) {
  const lines = linesOf(l);
  return (
    <div className="rounded-card bg-card px-4 py-3.5">
      <p className="flex items-center gap-3"><span className="font-medium">{logDate(l) || "No date"}</span>{l.rating ? <RatingStars value={l.rating} /> : null}</p>
      {l.note && <p className="mt-1.5 line-clamp-4 text-[15px] leading-snug [overflow-wrap:anywhere]">{l.note}</p>}
      {lines.length > 0 && <p className="mt-1 text-sm text-mut [overflow-wrap:anywhere]">{lines.join(" \u00b7 ")}</p>}
      {l.pictures.length > 0 && <p className="mt-3 flex gap-2">{l.pictures.map((p) => <img key={p} src={p} alt="" className="h-20 min-w-0 flex-1 max-w-28 rounded-tile object-cover" />)}</p>}
    </div>
  );
}
