"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CaretRight, Trash } from "@phosphor-icons/react";
import type { LogFormData } from "@/app/log-actions";
import { Panel } from "@/components/panel";
import { formOf, QuickLog as Line } from "@/components/quick-log";
import type { Off } from "@/components/row-text";
import { isBare } from "@/lib/log-lines";
import { QuickLog, type Details } from "@/lib/quick-log";
import { onItsWay, waitingFor } from "@/lib/waiting";

type Props = { id: string; name: string; flat?: boolean; /** What was filled in, each time something is. */ onFilled: (more: Details, last: LogFormData["last"]) => void; onForm?: (form: LogFormData) => void; onSaver?: (saver: QuickLog) => void };

/** The details of your last log of one thing, each saved by itself, as with the plus. Right after a tick it waits until that is in. */
function Ask({ id, name, flat, onFilled, onForm, onSaver }: Props) {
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
  useEffect(() => { if (saver) onSaver?.(saver); }, [saver, onSaver]);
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
export function DetailsSheet({ id, name, where, off, onClose }: { id: string; name: string; where: string | null; off?: Off; onClose: (filled: boolean) => void }) {
  const box = useRef<HTMLDialogElement>(null), filled = useRef(false), [form, setForm] = useState<LogFormData | null>(null), [saver, setSaver] = useState<QuickLog | null>(null), visits = form?.visits ?? 0;
  const close = () => box.current?.close();
  const remove = () => {
    const last = form?.last, full = filled.current || visits > 1 || !!form?.photos || (!!last && !isBare({ ...last, private: false }));
    close();
    // What was typed last is still on its way once this is gone.
    setTimeout(() => void (saver?.settled() ?? Promise.resolve()).then(() => off?.({ full, ...(visits > 1 && last && { log: last.id }) })), 50);
  };
  return (
    <Panel shown ref={box} aria-label={`Details of ${name}`} onClose={(e) => { if (e.target === box.current) onClose(filled.current); }}>
      <div className="flex items-center gap-2 pb-1.5 pl-4 pr-2 pt-1 desk:pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-xl font-semibold tracking-[-0.02em]">{name}</h2>
          {where && <p className="truncate text-sm text-mut">{where}</p>}
        </div>
        <button type="button" onClick={close} className="min-h-11 shrink-0 px-2 text-[15px] font-semibold text-acc">Done</button>
      </div>
      <Ask id={id} name={name} flat onFilled={() => { filled.current = true; }} onForm={setForm} onSaver={setSaver} />
      <div className="flex items-center justify-between border-t border-line px-4 text-[15px]">
        {off && form ? <button type="button" onClick={remove} className="-ml-1 inline-flex min-h-12 items-center gap-2 px-1 font-medium text-bad"><Trash size={18} aria-hidden />Remove</button> : <span />}
        <Link href={`/e/${id}`} onClick={close} className="inline-flex min-h-12 items-center gap-1.5 text-mut">{visits > 1 ? `All ${visits} visits` : "Open its page"}<CaretRight size={14} aria-hidden /></Link>
      </div>
    </Panel>
  );
}
