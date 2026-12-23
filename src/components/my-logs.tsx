"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PencilSimple, Plus, Star } from "@phosphor-icons/react";
import type { Progress } from "@/app/actions";
import { FollowAsk, type AskList } from "@/components/follow-ask";
import { sayMoved } from "@/components/log-button";
import { LogForm } from "@/components/log-form";
import { showToast } from "@/components/toast";
import type { EntityLog, FieldDef } from "@/lib/data";
import { isBare, logDate, logLines } from "@/lib/log-lines";

type Props = {
  entityId: string; fields: FieldDef[]; statusLabels: Record<string, string>; repeatable: boolean; logs: EntityLog[];
  venues: { name: string; city?: string; wikidata?: string }[]; generations: { from: number; name?: string }[]; versions: string[]; currency: string;
  /** A list to offer once it is logged. */ ask: AskList | null;
};
/** What makes sense before you went. */
const WISH = new Set(["note", "companions", "visibility"]);
const CARD = "overflow-hidden rounded-card border border-cl bg-card";

/**
 * On the page of a thing: what you logged, in a few lines. The pencil opens the form in its place, and saving folds it again.
 * It opens by itself right after the first tap on "Log it". `?log=1` (the (i) on a list) opens your latest log, `?log=<id>`
 * that one. Without a log yet, `?log=1` shows an empty form: nothing is logged until it is saved.
 */
export function MyLogs({ entityId, fields, statusLabels, repeatable, logs, venues, generations, versions, currency, ask }: Props) {
  const q = useSearchParams().get("log");
  const router = useRouter(), path = usePathname();
  const box = useRef<HTMLElement>(null);
  const visits = logs.filter((l) => l.status === "logged"), wish = logs.find((l) => l.status === "wishlisted");
  const latest = [...visits].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const asked = q === "1" ? latest?.id ?? "new" : q && visits.some((l) => l.id === q) ? q : null;
  const [open, setOpen] = useState<string | null>(asked);
  const [changed, setChanged] = useState(false);
  const [offer, setOffer] = useState<AskList | null>(null);
  const [seen, setSeen] = useState(q);
  if (q !== seen) { setSeen(q); if (asked) setOpen(asked); }
  const [had, setHad] = useState(visits.length);
  if (visits.length !== had) {
    setHad(visits.length);
    if (!visits.length) { setOffer(null); setOpen(null); }
    // Logged just now, or put back by Undo: then it has its details already.
    if (!had) { setOffer(ask); if (visits.length === 1 && isBare(latest)) setOpen(latest.id); }
  }
  useEffect(() => { if (asked) box.current?.scrollIntoView({ block: "center" }); }, [asked]);

  const fold = (id: string | null) => {
    setOpen(id);
    setChanged(false);
    if (q) router.replace(path, { scroll: false });
    // A long form that folds would leave you further down the page.
    if (!id) requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest" }));
  };
  const form = { entityId, venues, generations, versions, currency, onChanged: setChanged };
  const added = (_: boolean, moved: Progress[]) => { fold(null); sayMoved("Logged", moved); };
  const saved = (removed: boolean) => { fold(null); showToast({ title: removed ? "Log removed" : "Saved" }); };
  const head = (title: string, isNew = false) => (
    <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
      <h3 className="font-medium">{title}</h3>
      <button type="button" onClick={() => fold(null)} className="-mr-2 min-h-11 px-2 text-[15px] font-medium text-acc">{changed || isNew ? "Cancel" : "Done"}</button>
    </div>
  );
  const entry = (l: EntityLog, more: { fields: FieldDef[]; keep: boolean }) => {
    const label = (l.status === "wishlisted" ? statusLabels.wishlisted : statusLabels.logged) ?? "Logged";
    return open === l.id
      ? <div key={l.id} className={`${ROW} px-4 pb-4 pt-1`}>{head(label)}<LogForm {...form} {...more} edit={l} standing onSaved={saved} /></div>
      : <Folded key={l.id} log={l} label={label} onOpen={() => fold(l.id)} />;
  };
  const section = (title: string, children: ReactNode) => (
    <section ref={box} className="mt-6 scroll-mt-20">
      <h2 className="mb-2 text-sm font-medium text-mut">{title}</h2>
      <div className={CARD}>{children}</div>
    </section>
  );

  if (!visits.length) {
    if (open === "new") {
      return section("Your log", <div className="px-4 pb-4 pt-1">{head(statusLabels.logged ?? "Logged", true)}<LogForm {...form} fields={fields} edit={wish && { ...wish, status: "logged" }} keep onSaved={added} /></div>);
    }
    return wish ? section("For later", entry(wish, { fields: fields.filter((f) => WISH.has(f.key)), keep: true })) : null;
  }
  return (
    <>
      {offer && <FollowAsk entityId={entityId} list={offer} unsaved={!!open && changed} onClose={() => setOffer(null)} />}
      {section(visits.length > 1 ? "Your logs" : "Your log", (
        <>
          {/* The button at the top takes a single log off. */}
          {visits.map((l) => entry(l, { fields, keep: visits.length === 1 }))}
          {repeatable && (open === "new"
            ? <div className="px-4 pb-4 pt-1">{head("Another visit", true)}<LogForm {...form} fields={fields} another onSaved={added} /></div>
            : (
              <button type="button" onClick={() => fold("new")} className="flex min-h-12 w-full items-center gap-2 px-4 text-[15px] font-medium text-acc">
                <Plus size={15} weight="bold" aria-hidden />Log another visit
              </button>
            ))}
        </>
      ))}
    </>
  );
}
const ROW = "border-b border-line last:border-b-0";

/** One log, folded: when, how many stars, and what else you wrote down. */
function Folded({ log, label, onOpen }: { log: EntityLog; label: string; onOpen: () => void }) {
  const date = logDate(log), lines = logLines(log), bare = isBare(log);
  return (
    <button type="button" onClick={onOpen} className={`${ROW} flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left`}>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium">{label}{date && <span className="font-normal text-mut"> · {date}</span>}</span>
          {log.rating ? <Rated value={log.rating} /> : null}
        </span>
        {log.note && <span className="mt-1 line-clamp-3 text-[15px] [overflow-wrap:anywhere]">{log.note}</span>}
        {lines.length > 0 && <span className="mt-1 block text-sm text-mut [overflow-wrap:anywhere]">{lines.join(" · ")}</span>}
      </span>
      {bare ? <span className="shrink-0 text-[15px] font-medium text-acc">Add details</span>
        : <><span className="sr-only">Change</span><PencilSimple size={19} className="shrink-0 text-mut" aria-hidden /></>}
    </button>
  );
}

function Rated({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${value / 2} stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className="relative size-4">
          <Star size={16} weight={value >= i * 2 ? "fill" : "regular"} className={value >= i * 2 - 1 ? "text-acc" : "text-ring"} />
          {value === i * 2 - 1 && <span className="absolute inset-0 w-1/2 overflow-hidden text-acc"><Star size={16} weight="fill" /></span>}
        </span>
      ))}
    </span>
  );
}
