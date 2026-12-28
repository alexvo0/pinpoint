"use client";

import { createContext, useContext, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { CaretRight, Check, Columns } from "@phosphor-icons/react";
import { showTicks } from "@/app/own-list-actions";
import { Round } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import type { Together } from "@/lib/own-lists";

// A list you do together (Alex, 28 Dec 2026): small faces beside the boxes, or a column per person, and who is how far.

/** So many faces beside a name, and so many columns beside yours on a phone and on a computer. */
const FACES = 3, FEW = 3, MANY = 6;
type Person = Together["people"][number];
type Ctx = { list: { id: string; done: number; total: number }; all: Together; /** The others whose ticks show, furthest first. */ others: Person[]; cols: boolean; flip: () => void };
const Here = createContext<Ctx | null>(null);
export const useTogether = () => useContext(Here);

// Which look somebody chose, per list, on this device.
const looks = new Set<() => void>(), keyOf = (id: string) => `columns:${id}`;
const listen = (f: () => void) => { looks.add(f); return () => { looks.delete(f); }; };
const readLook = (id: string) => { try { return localStorage.getItem(keyOf(id)) === "1"; } catch { return false; } };

export function TogetherHost({ list, all, children }: { list: Ctx["list"]; all: Together | null; children: ReactNode }) {
  const cols = useSyncExternalStore(listen, () => readLook(list.id), () => false);
  if (!all) return children;
  const flip = () => {
    try { if (cols) localStorage.removeItem(keyOf(list.id)); else localStorage.setItem(keyOf(list.id), "1"); } catch { /* private mode: it stays as it is */ }
    looks.forEach((f) => f());
  };
  const others = all.people.filter((p) => !p.mine && p.done !== null).sort((a, b) => (b.done ?? 0) - (a.done ?? 0));
  return <Here.Provider value={{ list, all, others, cols: cols && others.length > 0, flip }}>{children}</Here.Provider>;
}

const Face = ({ p, size }: { p: Person; size: number }) => <Round name={p.name} username={p.username ?? undefined} photo={p.photo} mine={p.mine && !p.photo} size={size} />;
const first = (p: Person) => (p.mine ? "You" : p.name.split(" ")[0]);
const names = (who: Person[]) => new Intl.ListFormat("en").format(who.map((p) => p.name));

function Faces({ who, size }: { who: Person[]; size: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center">
      {who.slice(0, FACES).map((p, i) => <span key={p.id} className={`flex rounded-full ring-2 ring-card ${i ? "-ml-2" : ""}`}><Face p={p} size={size} /></span>)}
      {who.length > FACES && <span className="ml-1 text-xs text-mut">+{who.length - FACES}</span>}
    </span>
  );
}

/** Below the count: who is on it. A tap opens how far everybody is. */
export function TogetherLine() {
  const here = useTogether(), [open, setOpen] = useState(false);
  if (!here) return null;
  const { all } = here, others = all.people.filter((p) => !p.mine);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="mt-3 flex min-h-11 w-full items-center gap-2.5 text-left">
        {others.length > 0 && <Faces who={others} size={28} />}
        <span className="flex-1 text-[15px] text-mut">{others.length ? "You do this together" : "Nobody else is on it yet"}</span><CaretRight size={15} className="text-mut" aria-hidden />
      </button>
      {all.shown === null && others.length > 0 && <Ask />}
      {open && <TogetherSheet here={here} onClose={() => setOpen(false)} />}
    </>
  );
}

const useShow = () => {
  const here = useTogether()!, [pending, start] = useTransition();
  const show = (on: boolean) => start(async () => {
    const r = await showTicks(here.list.id, on).catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  return { show, pending };
};

/** Who was on the list before it became one you do together, or was asked by its maker, chooses first. */
function Ask() {
  const { show, pending } = useShow();
  const button = "min-h-11 flex-1 rounded-full px-4 text-[15px] font-semibold disabled:opacity-50";
  return (
    <section aria-label="Show what you tick" className="mt-1 rounded-card bg-card p-4">
      <p className="font-medium leading-snug">Show the others what you tick here?</p>
      <p className="mt-0.5 text-sm text-mut">Only on this list, never a private log.</p>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={pending} onClick={() => show(true)} className={`${button} bg-tint text-tk`}>Show them</button>
        <button type="button" disabled={pending} onClick={() => show(false)} className={`${button} bg-segb`}>Keep to myself</button>
      </div>
    </section>
  );
}

function TogetherSheet({ here, onClose }: { here: Ctx; onClose: () => void }) {
  const { show, pending } = useShow(), { all, list } = here;
  const rows = all.people.map((p) => ({ ...p, done: p.mine ? list.done : p.done })).sort((a, b) => (b.done ?? -1) - (a.done ?? -1));
  return (
    <Sheet title="Together" onClose={onClose}>
      <ul className="overflow-hidden rounded-card border border-edge bg-card">
        {rows.map((p) => (
          <li key={p.id} className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
            <Face p={p} size={36} /><span className="min-w-0 flex-1 truncate font-medium">{p.mine ? "You" : p.name}</span>
            {p.done === null ? <span className="text-sm text-mut">Not shown</span>
              : <span className="text-mut"><b className="font-display text-lg font-semibold tracking-[-0.03em] text-ink">{p.done.toLocaleString("en")}</b> of {list.total.toLocaleString("en")}</span>}
          </li>
        ))}
      </ul>
      <button type="button" role="switch" aria-checked={!!all.shown} disabled={pending} onClick={() => show(!all.shown)} className="mt-3 flex min-h-14 w-full items-center gap-3 rounded-card border border-edge bg-card px-4 py-2 text-left disabled:opacity-60">
        <span className="flex-1"><span className="block font-medium">Others here see what I tick</span><span className="block text-sm text-mut">Never a private log, a date, a note or a photo</span></span><Switch on={!!all.shown} />
      </button>
    </Sheet>
  );
}

const COL = "w-[34px] shrink-0", late = (i: number) => (i >= FEW ? "hidden desk:grid" : "grid");
/** Above the rows, when everybody has a column: who it is. */
export function TogetherHead() {
  const here = useTogether(), me = here?.all.people.find((p) => p.mine);
  if (!here?.cols || !me) return null;
  const cell = (p: Person, show = "grid") => <span key={p.id} className={`${COL} ${show} justify-items-center gap-1`}><Face p={p} size={28} /><span className="w-10 truncate text-center">{first(p)}</span></span>;
  return <div className="mb-2 mt-4 flex items-end justify-end gap-3 px-4 text-xs text-mut">{here.others.slice(0, MANY).map((p, i) => cell(p, late(i)))}{cell(me)}</div>;
}

/** Between the name and the box of a row: who else ticked it. */
export function RowPeople({ id }: { id: string }) {
  const here = useTogether();
  if (!here) return null;
  const has = new Set(here.all.ticks[id] ?? []), who = here.others.filter((p) => has.has(p.id));
  const said = who.length > 0 && <span className="sr-only">Also ticked by {names(who)}</span>;
  if (!here.cols) return said && <>{said}<Faces who={who} size={24} /></>;
  return (
    <>
      {said}
      {here.others.slice(0, MANY).map((p, i) => (
        <span key={p.id} aria-hidden className={`${COL} ${late(i)} place-items-center text-mut`}>{has.has(p.id) ? <Check size={18} weight="bold" /> : <i className="size-1.5 rounded-full bg-ring/50" />}</span>
      ))}
    </>
  );
}
/** Your own box: as wide as a column when there are columns, without the pencil, so all of them stand in line. */
export function MyColumn({ children }: { children: ReactNode }) {
  return useTogether()?.cols ? <span className={`${COL} grid place-items-center [&>a]:hidden [&>button:has(~button)]:hidden`}>{children}</span> : children;
}

/** In the filter: faces, or a column per person. */
export function ColumnsChoice({ onPick }: { onPick: () => void }) {
  const here = useTogether();
  if (!here || !here.others.length) return null;
  return (
    <li role="none" className="border-t border-line">
      <button type="button" role="menuitemcheckbox" aria-checked={here.cols} onClick={() => { here.flip(); onPick(); }} className={`flex min-h-11 w-full items-center gap-2.5 px-4 text-left text-sm font-medium hover:bg-bg ${here.cols ? "text-acc" : "text-ink"}`}>
        <Columns size={18} aria-hidden /><span className="flex-1">A column per person</span><Check size={16} weight="bold" aria-hidden className={here.cols ? "" : "invisible"} />
      </button>
    </li>
  );
}
