"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CaretRight, Plus, X } from "@phosphor-icons/react";
import { visitForm, type VisitForm } from "@/app/log-actions";
import { CategoryTile } from "@/components/icon";
import { LogForm } from "@/components/log-form";
import { Panel } from "@/components/panel";
import type { EntityLog } from "@/lib/data";
import type { LogInput } from "@/lib/log-input";
import { momentText } from "@/lib/log-lines";
import { showToast } from "@/components/toast";

/** Put this where the card stands on a computer. On a phone it is a panel over the page. */
export const Beside = () => <div id="beside" className="hidden desk:block desk:empty:hidden" />;
const wide = "(min-width: 1000px)";
export const useBeside = () => useSyncExternalStore(
  (on) => { const m = matchMedia(wide); m.addEventListener("change", on); return () => m.removeEventListener("change", on); },
  () => (matchMedia(wide).matches ? document.getElementById("beside") : null), () => null);

const actsOf = (l: Pick<EntityLog, "fields">) => (Array.isArray(l.fields.acts) ? (l.fields.acts as { name: string }[]).map((a) => a.name) : []);
const venueOf = (l: Pick<EntityLog, "fields">) => (l.fields.venue as { name?: string } | undefined)?.name ?? null;
/** What was filled in before the list is there, as a log that exists, so the same form can show it. */
const asLog = (v: LogInput, i: number): EntityLog => ({
  id: String(i), status: v.status, occurred_on: null, rating: v.rating ?? null, year: v.year ?? null, month: v.month ?? null, day: v.day ?? null,
  note: v.note ?? "", private: v.private ?? false, mode: v.mode ?? "", fields: v.fields ?? {}, companions: (v.companions ?? []).map((c) => c.trim()).filter(Boolean), price: v.price ?? null, createdAt: "",
});
/** Below its name on the list. */
export const visitText = (v: LogInput) => ({ year: v.year ?? null, month: v.month ?? null, day: v.day ?? null, venue: venueOf(asLog(v, 0)), at: null, acts: actsOf(asLog(v, 0)) });

/**
 * Where, when and with whom, for one thing on a list you make or change. Several times are several logs. With `held` the list
 * isn't saved yet: what is filled in goes back to the page and is logged together with the list.
 */
export function VisitPanel({ name, type, entityId, details, held, onHeld, onClose }: {
  name: string; type: string; entityId: string | null; details: string[]; held?: LogInput[]; onHeld?: (all: LogInput[]) => void; onClose: () => void;
}) {
  const host = useBeside(), dialog = useRef<HTMLDialogElement>(null), head = useRef<HTMLHeadingElement>(null);
  const [form, setForm] = useState<VisitForm | null>(null), [failed, setFailed] = useState(false), [again, setAgain] = useState(0);
  const extra = details.join();
  useEffect(() => {
    let live = true;
    visitForm(entityId, type, extra ? extra.split(",") : []).catch(() => null).then((f) => { if (live) { setForm(f); setFailed(!f); } });
    return () => { live = false; };
  }, [entityId, type, extra, again]);
  useEffect(() => { if (host) head.current?.focus(); }, [host]);

  const visits = held ? held.map(asLog) : form?.logs ?? [];
  // Which one the form shows. Until somebody picks: the newest, or a new one.
  const [picked, setPicked] = useState<string | null>(null), [changed, setChanged] = useState(false);
  const at = picked ?? visits[0]?.id ?? "new", edit = at === "new" ? null : visits.find((l) => l.id === at) ?? null;
  // A form of its own each time, also when a new one follows a new one.
  const [turn, setTurn] = useState(0), next = useRef(false);
  const close = () => (host ? onClose() : dialog.current?.close());
  const saved = (removed: boolean) => {
    const more = next.current;
    next.current = false;
    if (!held) showToast({ title: removed ? "Log removed" : "Saved" });
    if (more) { setPicked("new"); setTurn(turn + 1); if (!held) setAgain((n) => n + 1); } else close();
  };
  const save = (input: LogInput) => onHeld?.(edit && held ? held.map((v, i) => (String(i) === edit.id ? input : v)) : [input, ...(held ?? [])]);
  const others = visits.filter((l) => l.id !== at);
  const more = (submit: () => void): ReactNode => (
    <>
      {others.length > 0 && (
        <ul aria-label="Other times" className="overflow-hidden rounded-tabs border border-cl">
          {others.map((l) => (
            <li key={l.id} className="border-b border-line last:border-b-0">
              <button type="button" onClick={() => setPicked(l.id)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-[15px]">
                <span className="min-w-0 flex-1 truncate">{momentText({ year: l.year, month: l.month, day: l.day, venue: venueOf(l), at: null, acts: actsOf(l) }) || "Without details"}</span><CaretRight size={14} className="shrink-0 text-mut" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="inline-flex min-h-11 items-center gap-2 justify-self-start text-[15px] font-medium text-acc"
        onClick={() => { if (changed) { next.current = true; submit(); } else setPicked("new"); }}>
        <Plus size={15} weight="bold" aria-hidden />{type === "artist" ? "Seen them another time" : "Another time"}
      </button>
    </>
  );
  const inside = (
    <div className="flex max-h-[85dvh] flex-col p-4 pt-2 desk:max-h-none desk:p-5">
      <div className="flex items-center gap-3 pb-3">
        <CategoryTile categoryKey={type} size={40} />
        <h2 ref={head} tabIndex={-1} className="min-w-0 flex-1 font-display text-2xl font-semibold leading-tight tracking-[-0.03em] outline-none [overflow-wrap:anywhere]">{name}</h2>
        <button type="button" onClick={close} aria-label="Close" className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-segb"><X size={20} aria-hidden /></button>
      </div>
      <div className="-mx-1 min-h-0 overflow-y-auto px-1 desk:mx-0 desk:overflow-visible desk:px-0">
        {form ? (
          <LogForm key={`${at} ${turn}`} entityId={entityId ?? "0"} name={name} fields={form.fields} currency={form.currency} edit={edit} another={visits.length > 0}
            onChanged={setChanged} onSaved={saved} beside={{ more: at === "new" && !visits.length && !changed ? undefined : more }}
            hold={held ? { save, remove: () => onHeld?.(held.filter((_, i) => String(i) !== edit?.id)) } : undefined} />
        ) : failed ? <p className="flex min-h-14 items-center justify-between gap-3 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => { setFailed(false); setAgain(again + 1); }} className="min-h-11 font-medium text-acc">Try again</button></p>
          : <div role="status" aria-label="Loading" className="h-52 animate-pulse rounded-card bg-segb/60" />}
      </div>
    </div>
  );
  return host
    ? createPortal(<section aria-label={name} className="sticky top-24 mb-5 rounded-card border border-edge bg-card">{inside}</section>, host)
    : <Panel shown ref={dialog} aria-label={name} onClose={onClose}>{inside}</Panel>;
}
