"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarBlank, Lock, PencilSimple, Plus } from "@phosphor-icons/react";
import { FollowAsk } from "@/components/follow-ask";
import { sayMoved } from "@/components/log-button";
import { LogForm } from "@/components/log-form";
import { RatingStars } from "@/components/rating";
import { showToast } from "@/components/toast";
import type { AskList, EntityLog, FieldDef } from "@/lib/data";
import type { Progress } from "@/lib/moved";
import { isBare, logDate, logLines } from "@/lib/log-lines";

type Props = {
  entityId: string; name: string; fields: FieldDef[]; statusLabels: Record<string, string>; repeatable: boolean; logs: EntityLog[];
  currency: string;
  /** Lists to offer once it is logged. */ asks: AskList[];
};
/** What makes sense before you went. */
const WISH = new Set(["note", "companions", "visibility"]);
export const CARD = "overflow-hidden rounded-card border border-edge bg-card";

/**
 * On the page of a thing: what you logged. One log is a small card with what you filled in; several visits stand along a line, like
 * the diary. The pencil opens the form in its place, and saving folds it again.
 * It opens by itself right after the first tap on "Log it". `?log=1` (the (i) on a list) opens your latest log, `?log=<id>`
 * that one. Without a log yet, `?log=1` shows an empty form: nothing is logged until it is saved.
 */
export function MyLogs({ entityId, name, fields, statusLabels, repeatable, logs, currency, asks }: Props) {
  const q = useSearchParams().get("log");
  const router = useRouter(), path = usePathname();
  const box = useRef<HTMLElement>(null);
  const visits = logs.filter((l) => l.status === "logged"), wish = logs.find((l) => l.status === "wishlisted");
  const latest = [...visits].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const asked = q === "1" ? latest?.id ?? "new" : q && visits.some((l) => l.id === q) ? q : null;
  const [open, setOpen] = useState<string | null>(asked);
  const [changed, setChanged] = useState(false);
  const [offer, setOffer] = useState<AskList[]>([]);
  const [seen, setSeen] = useState(q);
  if (q !== seen) { setSeen(q); if (asked) setOpen(asked); }
  const [had, setHad] = useState(visits.length);
  if (visits.length !== had) {
    setHad(visits.length);
    if (!visits.length) { setOffer([]); setOpen(null); }
    // Logged just now, or put back by Undo: then it has its details already.
    if (!had) { setOffer(asks); if (visits.length === 1 && isBare(latest)) setOpen(latest.id); }
  }
  useEffect(() => { if (asked) box.current?.scrollIntoView({ block: "center" }); }, [asked]);

  const fold = (id: string | null) => {
    setOpen(id);
    setChanged(false);
    if (q) router.replace(path, { scroll: false });
    // A long form that folds would leave you further down the page.
    if (!id) requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest" }));
  };
  const form = { entityId, name, currency, onChanged: setChanged };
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
      ? <div key={l.id} className={visits.length > 1 ? "border-b border-line px-4 pb-4 pt-1" : "px-4 pb-4 pt-1"}>{head(label)}<LogForm {...form} {...more} edit={l} standing onSaved={saved} /></div>
      : visits.length > 1 && l.status === "logged"
        ? <Visit key={l.id} log={l} label={label} onOpen={() => fold(l.id)} />
        : <Folded key={l.id} log={l} label={label} onOpen={() => fold(l.id)} />;
  };
  const section = (title: string, children: ReactNode, end?: ReactNode) => (
    <section ref={box} className="mt-6 scroll-mt-20">
      <div className="mb-2 flex items-center justify-between gap-3"><h2 className="heading">{title}</h2>{end}</div>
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
      {offer.length > 0 && <FollowAsk lists={offer} onClose={() => setOffer([])} />}
      {section(visits.length > 1 ? `Your ${visits.length} visits` : "Your log", (
        <>
          {/* The button at the top takes a single log off. */}
          {visits.map((l) => entry(l, { fields, keep: visits.length === 1 }))}
          {repeatable && (open === "new"
            ? <div className="px-4 pb-4 pt-1">{head("Another time", true)}<LogForm {...form} fields={fields} another onSaved={added} /></div>
            : (
              <button type="button" onClick={() => fold("new")} className={`flex min-h-12 w-full items-center gap-2 px-4 text-[15px] font-medium text-acc desk:hidden ${visits.length > 1 ? "" : "border-t border-line"}`}>
                <Plus size={15} weight="bold" aria-hidden />Log another time
              </button>
            ))}
        </>
      ), repeatable && open !== "new" && <button type="button" onClick={() => fold("new")} className="-my-2.5 hidden min-h-11 text-[15px] font-medium text-acc desk:block">Log another time</button>)}
    </>
  );
}

/** One log as a small card: when, your stars, your words, and the rest as small labels. */
export function Folded({ log, label, onOpen }: { log: EntityLog; label: string; onOpen: () => void }) {
  const date = logDate(log), lines = logLines(log);
  if (isBare(log)) {
    return (
      <button type="button" onClick={onOpen} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1 font-medium">{label}</span>
        <span className="shrink-0 text-[15px] font-medium text-acc">Add details</span>
      </button>
    );
  }
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 px-4 py-3.5 text-left">
      <span className="min-w-0 flex-1">
        <span className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium">{date ? <><CalendarBlank size={17} className="text-mut" aria-hidden />{date}</> : label}</span>
          {log.rating ? <RatingStars value={log.rating} outline /> : null}
        </span>
        {log.note && <span className="mt-1.5 line-clamp-3 text-[15px] leading-snug [overflow-wrap:anywhere]">{log.note}</span>}
        {lines.length > 0 && (
          <span className="mt-2.5 flex flex-wrap gap-1.5">
            {lines.map((x) => <span key={x} className="inline-flex max-w-full items-center gap-1 rounded-full bg-rg px-2.5 py-1 text-[13px] font-medium leading-snug [overflow-wrap:anywhere]">{x === "Private" && <Lock size={12} aria-hidden />}{x}</span>)}
          </span>
        )}
      </span>
      <span className="sr-only">Change</span><PencilSimple size={19} className="mt-0.5 shrink-0 text-mut" aria-hidden />
    </button>
  );
}

/** One of several visits: a dot on the line, the date, and the rest small below it. */
function Visit({ log, label, onOpen }: { log: EntityLog; label: string; onOpen: () => void }) {
  const lines = logLines(log);
  return (
    <button type="button" onClick={onOpen} className="group/visit relative flex min-h-[50px] w-full items-center gap-3.5 px-4 py-2 text-left">
      <span aria-hidden className="absolute bottom-0 left-[21px] top-0 w-px bg-cl group-first/visit:top-1/2 group-last/visit:bottom-1/2" />
      <span aria-hidden className="relative size-[11px] shrink-0 rounded-full bg-acc ring-4 ring-card" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium leading-snug">{logDate(log) || label}</span>
        {log.note && <span className="line-clamp-2 text-sm leading-snug [overflow-wrap:anywhere]">{log.note}</span>}
        {lines.length > 0 && <span className="block text-xs leading-snug text-mut [overflow-wrap:anywhere]">{lines.join("\u00a0· ")}</span>}
      </span>
      {log.rating ? <RatingStars value={log.rating} /> : null}
      <span className="sr-only">Change</span><PencilSimple size={17} className="shrink-0 text-mut" aria-hidden />
    </button>
  );
}
