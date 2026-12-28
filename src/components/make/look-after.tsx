"use client";

import { useState, type ReactNode } from "react";
import { Check, Plus, Warning, X } from "@phosphor-icons/react";
import { addToOwnList, looked, removeFromOwnList } from "@/app/own-list-actions";
import { useChange, Wrong } from "@/components/make/edit-list";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import { closedText } from "@/lib/closed";
import { kindLook, type ListCare, type LookThing } from "@/lib/own-lists";

export const lookCount = (l: ListCare) => (l.closed?.length ?? 0) + (l.twice?.length ?? 0) + (l.new?.length ?? 0);
const head = "mb-1 text-sm font-medium text-mut", card = "overflow-hidden rounded-card border border-edge bg-card", line = "border-b border-line last:border-b-0";
const word = "tap-tall relative min-h-10 shrink-0 rounded-full px-3 text-[15px] font-semibold disabled:opacity-50";

const Thing = ({ t, sub, children }: { t: LookThing; sub?: string | null; children: ReactNode }) => (
  <div className="flex min-h-15 items-center gap-3 py-2 pl-4 pr-2">
    <CategoryTile categoryKey={t.type} look={kindLook(t.type, t.kind ?? null)} size={36} />
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block font-medium leading-snug">{t.name}</span>{sub && <span className="block text-sm text-mut">{sub}</span>}</span>
    <span className="flex shrink-0 items-center">{children}</span>
  </div>
);

/** What needs a look on your list, beside Add: what closed, what is on it twice, what is new on the list it came from (Alex, 26 Dec 2026). */
export function LookAfter({ listId, look }: { listId: string; look: ListCare }) {
  const [open, setOpen] = useState(false);
  const { error, pending, run } = useChange();
  const closed = look.closed ?? [], twice = look.twice ?? [], fresh = look.new ?? [], total = lookCount(look);
  if (!total) return null;
  // One kind says itself what it is.
  const says = total === closed.length ? `${total} closed` : total === twice.length ? `${total} on here twice` : total === fresh.length ? `${total} new` : `${total} to look at`;
  const off = (t: LookThing) => run(() => removeFromOwnList(listId, t.id), `${t.name} is off this list`);
  const add = (all: LookThing[]) => run(async () => {
    const r = await addToOwnList(listId, all.map((t) => ({ id: t.id, name: t.name, type: t.type, country: null })));
    if (r.ok) await looked(listId, "new", all.map((t) => t.id)).catch(() => null);
    return r;
  }, all.length === 1 ? `${all[0].name} is on your list` : `${all.length} things are on your list`);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="tap-tall relative flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--cycling-tint)] px-3 text-sm font-semibold text-[var(--cycling-deep)]"><Warning size={16} weight="fill" aria-hidden />{says}</button>
      {open && (
        <Sheet title={total === 1 ? "1 thing to look at" : `${total} things to look at`} onClose={() => setOpen(false)}>
          <div className="grid grid-cols-1 gap-4 pb-1">
            {closed.length > 0 && (
              <section aria-labelledby="look-closed">
                <h3 id="look-closed" className={head}>Closed</h3>
                <ul className={card}>{closed.map((t) => (
                  <li key={t.id} className={line}><Thing t={t} sub={closedText(t.closed, t.reopens)}>
                    <button type="button" disabled={pending} aria-label={`Keep ${t.name}`} className={`${word} text-acc`} onClick={() => run(() => looked(listId, "closed", [t.id]), "It stays on your list")}>Keep</button>
                    <button type="button" disabled={pending} aria-label={`Take ${t.name} off`} className={`${word} text-bad`} onClick={() => off(t)}>Take off</button>
                  </Thing></li>
                ))}</ul>
              </section>
            )}
            {twice.length > 0 && (
              <section aria-labelledby="look-twice">
                <h3 id="look-twice" className={head}>Maybe on here twice</h3>
                <ul className="grid gap-2">{twice.map((pair) => (
                  <li key={pair.map((t) => t.id).join()} className={card}>
                    {pair.map((t) => <div key={t.id} className="border-b border-line"><Thing t={t} sub={[t.place, t.year].filter(Boolean).join(", ") || null}>
                      <button type="button" disabled={pending} aria-label={`Take ${t.name} off`} className={`${word} text-bad`} onClick={() => off(t)}>Take off</button></Thing></div>)}
                    <button type="button" disabled={pending} onClick={() => run(() => looked(listId, "twice", pair.map((t) => t.id)), "Both stay on your list")} className="flex min-h-12 w-full items-center justify-center gap-1.5 text-[15px] font-semibold text-acc focus-visible:-outline-offset-2 disabled:opacity-50"><Check size={16} weight="bold" aria-hidden />They are different, keep both</button>
                  </li>
                ))}</ul>
              </section>
            )}
            {fresh.length > 0 && (
              <section aria-labelledby="look-new">
                <div className="flex items-center justify-between gap-3">
                  <h3 id="look-new" className={`${head} min-w-0 [overflow-wrap:anywhere]`}>New on {look.from?.name}</h3>
                  {fresh.length > 1 && <button type="button" disabled={pending} onClick={() => add(fresh)} className={`${word} text-acc`}>Add all</button>}
                </div>
                <ul className={card}>{fresh.map((t) => (
                  <li key={t.id} className={line}><Thing t={t} sub={t.place}>
                    <button type="button" disabled={pending} aria-label={`Not for this list: ${t.name}`} onClick={() => run(() => looked(listId, "new", [t.id]), "Put away")} className="grid size-11 place-items-center text-mut disabled:opacity-50"><X size={18} aria-hidden /></button>
                    <button type="button" disabled={pending} aria-label={`Add ${t.name}`} onClick={() => add([t])} className="grid size-11 place-items-center text-tk disabled:opacity-50"><Plus size={20} weight="bold" aria-hidden /></button>
                  </Thing></li>
                ))}</ul>
              </section>
            )}
            <Wrong text={error} />
          </div>
        </Sheet>
      )}
    </>
  );
}
