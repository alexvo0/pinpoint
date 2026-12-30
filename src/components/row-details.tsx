"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CaretRight, Trash } from "@phosphor-icons/react";
import type { LogFormData } from "@/app/log-actions";
import { askUnlog, design } from "@/components/unlog-ask";
import { Panel } from "@/components/panel";
import { formOf, QuickLog as Line } from "@/components/quick-log";
import { QuickLog, type Details } from "@/lib/quick-log";
import { onItsWay, waitingFor } from "@/lib/waiting";

type Props = { id: string; name: string; flat?: boolean; /** What was filled in, each time something is. */ onFilled: (more: Details, last: LogFormData["last"]) => void; onForm?: (form: LogFormData) => void };

/** The details of your last log of one thing, each saved by itself, as with the plus. Right after a tick it waits until that is in. */
function Ask({ id, name, flat, onFilled, onForm }: Props) {
  const [form, setForm] = useState<LogFormData | "failed" | null>(null), [again, setAgain] = useState(0), told = useRef(onForm);
  useEffect(() => {
    let gone = false;
    void Promise.resolve(onItsWay(id)).then(() => formOf(id)).catch(() => null).then((f) => {
      if (gone) return;
      setForm(f ?? "failed");
      if (f) told.current?.(f);
    });
    return () => { gone = true; };
  }, [id, again]);
  const saver = useMemo(() => {
    if (!form || form === "failed") return null;
    // It still waits here for a connection: then the details go along with it.
    const { status: _, another = false, ...waits } = waitingFor(id).findLast((w) => !w.way)?.log ?? { status: "logged" };
    void _;
    return new QuickLog({ id, name, way: null }, another, waits, waitingFor(id).some((w) => !w.way) ? null : form.last?.id ?? null);
  }, [form, id, name]);
  if (form === "failed") return <p className="flex min-h-14 items-center justify-between gap-3 px-4 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => { setForm(null); setAgain(again + 1); }} className="min-h-11 font-medium text-acc">Try again</button></p>;
  if (!form || !saver) return <div role="status" aria-label="Loading" className="mx-4 mb-4 mt-1 h-[132px] animate-pulse rounded-card bg-segb/60" />;
  return <Line flat={flat} t={{ id, fields: form.fields, type: form.type, whole: true }} saver={saver} had={form.last ? { log: form.last, photos: form.photos } : undefined} onFilled={(more) => onFilled(more, form.last)} />;
}

/** While adding: below the row itself, because a pop-up is open already. */
export function DetailsBelow(props: Props) {
  const box = useRef<HTMLLIElement>(null);
  const see = () => { requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })); };
  useEffect(see, []);
  return <li ref={box} className="border-b border-line pt-1 last:border-b-0"><Ask {...props} flat onForm={see} /></li>;
}

/** From a list: a small pop-up over it. With several visits it is about the last one, and the others are one tap away. */
export function DetailsSheet({ id, name, where, onClose }: { id: string; name: string; where: string | null; onClose: (filled: boolean) => void }) {
  const box = useRef<HTMLDialogElement>(null), filled = useRef(false), [visits, setVisits] = useState(0), [last, setLast] = useState<string>(), how = design("pencil");
  const off = () => { close(); askUnlog({ id, name, log: visits > 1 ? last : undefined }); };
  const close = () => box.current?.close();
  return (
    <Panel shown ref={box} aria-label={`Details of ${name}`} onClose={(e) => { if (e.target === box.current) onClose(filled.current); }}>
      <div className="flex items-center gap-2 pb-1.5 pl-4 pr-2 pt-1 desk:pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-xl font-semibold tracking-[-0.02em]">{name}</h2>
          {where && <p className="truncate text-sm text-mut">{where}</p>}
        </div>
        {how === "b" && <button type="button" onClick={off} aria-label="Remove log" className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><Trash size={20} /></button>}
        <button type="button" onClick={close} className="min-h-11 shrink-0 px-2 text-[15px] font-semibold text-acc">Done</button>
      </div>
      <Ask id={id} name={name} flat onFilled={() => { filled.current = true; }} onForm={(f) => { setVisits(f.visits); setLast(f.last?.id); }} />
      {how === "c" && <button type="button" onClick={off} className="flex min-h-12 w-full items-center gap-2.5 border-t border-line px-4 text-[15px] font-medium text-bad"><Trash size={18} />Remove log</button>}
      {how === "a" ? (
        <div className="flex min-h-12 items-center justify-between border-t border-line px-4 text-[15px]">
          <button type="button" onClick={off} className="inline-flex min-h-12 items-center gap-2 font-medium text-bad"><Trash size={18} aria-hidden />Remove</button>
          <Link href={`/e/${id}`} onClick={close} className="inline-flex min-h-12 items-center gap-1.5 text-mut">{visits > 1 ? `All ${visits} visits` : "Open its page"}<CaretRight size={14} aria-hidden /></Link>
        </div>
      ) : <Link href={`/e/${id}`} onClick={close} className="flex min-h-12 items-center justify-between border-t border-line px-4 text-[15px] text-mut">{visits > 1 ? `All ${visits} visits` : "Open its page"}<CaretRight size={14} aria-hidden /></Link>}
    </Panel>
  );
}
