"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Trash } from "@phosphor-icons/react";
import type { LogToGo } from "@/app/details/logs/route";
import { removeLog } from "@/app/actions";
import { Sheet } from "@/components/profile/sheet";
import { RatingStars } from "@/components/rating";
import { showToast } from "@/components/toast";
import { logDate, logLines } from "@/lib/log-lines";

type Asked = { id: string; name: string; /** Chosen already: the log the pencil was about. */ log?: string };
let show: ((of: Asked) => void) | null = null;
export const askUnlog = (of: Asked) => show?.(of);
/** PROTOTYPE: which design. */
export const design = (k: string) => { try { return localStorage.getItem(`pu-${k}`) ?? "a"; } catch { return "a"; } };

export function UnlogHost() {
  const path = usePathname(), [at, setAt] = useState<(Asked & { path: string }) | null>(null);
  useEffect(() => { const mine = (of: Asked) => setAt({ ...of, path }); show = mine; return () => { if (show === mine) show = null; }; }, [path]);
  if (at && at.path !== path) setAt(null);
  return at && <UnlogAsk key={at.id} {...at} onClose={() => setAt(null)} />;
}
const pics = (n: number) => (n === 1 ? "photo" : `${n} photos`);
const RED = "flex min-h-12 w-full items-center justify-center rounded-button bg-bad font-semibold text-card disabled:bg-rg disabled:text-mut";
const GREY = "flex min-h-12 w-full items-center justify-center rounded-button bg-rg font-semibold";

function UnlogAsk({ id, name, log, onClose }: Asked & { onClose: () => void }) {
  const [logs, setLogs] = useState<LogToGo[] | null>(null), [on, setOn] = useState<string[]>(log ? [log] : []);
  useEffect(() => { void fetch("/details/logs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).then((r) => r.json()).then(setLogs); }, [id]);
  const go = (which: LogToGo[]) => async (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.closest("dialog")?.close();
    for (const l of which) await removeLog(l.id);
    showToast({ title: which.length > 1 ? `${which.length} visits removed` : logs!.length > 1 ? "Visit removed" : "Log removed", line: name, ...(!which.some((l) => l.photos) && { action: { label: "Undo", run: () => {} } }) });
  };
  if (!logs) return <Sheet title="Remove your log?" sub={name} onClose={onClose}><div className="h-28 animate-pulse rounded-card bg-off" /></Sheet>;
  if (logs.length < 2) return <One name={name} l={logs[0]} go={go} onClose={onClose} />;
  const how = design("many"), chosen = logs.filter((l) => on.includes(l.id)), lost = chosen.reduce((n, l) => n + l.photos, 0), all = on.length === logs.length;
  if (how === "c") return (
    <Sheet title="Remove which visits?" sub={name} onClose={onClose}>
      <div className="flex flex-col gap-2.5 pb-1 pt-1">
        <button type="button" onClick={go([logs[0]])} className={GREY}>Only the last, {logDate(logs[0])}</button>
        <button type="button" onClick={go(logs)} className={RED}>All {logs.length} visits</button>
      </div>
    </Sheet>
  );
  if (how === "b") return (
    <Sheet title={`Your ${logs.length} visits`} sub={name} onClose={onClose}>
      <ul className="overflow-hidden rounded-card bg-card">{logs.map((l) => (
        <li key={l.id} className="flex min-h-[58px] items-center gap-3 border-b border-line pl-4 pr-1 last:border-b-0"><What l={l} />
          <button type="button" aria-label="Remove this visit" className="inline-flex size-11 items-center justify-center text-bad"><Trash size={20} /></button></li>))}
      </ul>
      <button type="button" onClick={go(logs)} className="mt-2 flex min-h-12 w-full items-center justify-center font-semibold text-bad">Remove all {logs.length}</button>
    </Sheet>
  );
  return (
    <Sheet title="Remove which visits?" sub={name} onClose={onClose}>
      <ul className="overflow-hidden rounded-card bg-card">
        {logs.map((l) => <Choose key={l.id} on={on.includes(l.id)} onClick={() => setOn(on.includes(l.id) ? on.filter((x) => x !== l.id) : [...on, l.id])}><What l={l} /></Choose>)}
        <Choose on={all} onClick={() => setOn(all ? [] : logs.map((l) => l.id))}><span className="flex-1 font-medium">All {logs.length} visits</span></Choose>
      </ul>
      {lost > 0 && <p className="px-1 pt-3 text-sm text-mut">Your {pics(lost)} can&rsquo;t come back</p>}
      <div className="pb-1 pt-3"><button type="button" disabled={!chosen.length} onClick={go(chosen)} className={RED}>{chosen.length ? `Remove ${chosen.length} ${chosen.length > 1 ? "visits" : "visit"}` : "Remove"}</button></div>
    </Sheet>
  );
}
const Choose = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0"><button type="button" role="checkbox" aria-checked={on} onClick={onClick} className="flex min-h-[58px] w-full items-center gap-3 px-4 py-2 text-left">
    {children}<span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-bad bg-bad text-card" : "border-ring text-transparent"}`}><Check size={15} weight="bold" /></span>
  </button></li>
);
/** One visit on a line: its day, what was filled in, a photo. */
function What({ l }: { l: LogToGo }) {
  const small = [l.note, ...logLines(l)].filter(Boolean).join(" \u00b7 ");
  return (
    <>
      <span className="min-w-0 flex-1"><span className="flex items-center gap-2.5"><span className="font-medium">{logDate(l) || "No date"}</span>{l.rating ? <RatingStars value={l.rating} /> : null}</span>
        {small && <span className="block truncate text-sm text-mut">{small}</span>}</span>
      {l.pictures[0] && <span className="relative shrink-0"><img src={l.pictures[0]} alt="" className="size-10 rounded-[10px] object-cover" />{l.photos > 1 && <span className="absolute -bottom-1 -right-1 rounded-full bg-ink px-1.5 text-[11px] font-semibold text-card">{l.photos}</span>}</span>}
    </>
  );
}
function One({ name, l, go, onClose }: { name: string; l: LogToGo; go: (w: LogToGo[]) => (e: React.MouseEvent<HTMLElement>) => void; onClose: () => void }) {
  const how = design("one"), lines = logLines(l), lost = l.photos > 0 ? `Your ${pics(l.photos)} can\u2019t come back` : null;
  if (how === "b") return <Sheet title="Remove your log?" sub={lost ?? name} onClose={onClose}><div className="mt-2 pb-1"><button type="button" onClick={go([l])} className={RED}>Remove</button></div></Sheet>;
  return (
    <Sheet title="Remove your log?" sub={name} onClose={onClose}>
      <div className="rounded-card bg-card px-4 py-3.5">
        <span className="flex items-center gap-3"><span className="font-medium">{logDate(l) || "No date"}</span>{l.rating ? <RatingStars value={l.rating} /> : null}</span>
        {l.note && <span className="mt-1.5 block text-[15px] leading-snug">{l.note}</span>}
        {lines.length > 0 && <span className="mt-1 block text-sm text-mut">{lines.join(" \u00b7 ")}</span>}
        {l.pictures.length > 0 && <span className="mt-3 flex gap-2">{l.pictures.map((p) => <img key={p} src={p} alt="" className="h-20 w-24 rounded-[12px] object-cover" />)}</span>}
      </div>
      {lost && <p className="px-1 pt-3 text-sm text-mut">{lost}</p>}
      <div className={`pb-1 pt-3 ${how === "c" ? "flex gap-2.5" : ""}`}>
        {how === "c" && <button type="button" onClick={(e) => e.currentTarget.closest("dialog")?.close()} className={GREY}>Keep</button>}
        <button type="button" onClick={go([l])} className={RED}>Remove</button>
      </div>
    </Sheet>
  );
}
