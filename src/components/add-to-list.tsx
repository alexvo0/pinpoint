"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ListPlus, Plus } from "@phosphor-icons/react";
import { addToOwnList, listsFor, removeFromOwnList } from "@/app/own-list-actions";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import type { ListFor } from "@/lib/own-lists";

/** On a thing: put it on the lists you made. */
export function AddToList({ entityId, signedIn, small = false }: { entityId: string; signedIn: boolean; /** Only the icon, beside the lists it counts for. */ small?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<ListFor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const show = () => {
    if (!signedIn) return router.push(`/login?next=${encodeURIComponent(path)}`);
    setOpen(true); setError(null); setLists(null);
    start(async () => {
      const r = await listsFor(entityId).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      if (r.ok) setLists(r.data); else setError(r.error);
    });
  };
  const toggle = (l: ListFor) => {
    const set = (on: boolean) => setLists((all) => all?.map((x) => (x.id === l.id ? { ...x, on } : x)) ?? null);
    set(!l.on); setError(null); setBusy(l.id);
    start(async () => {
      const r = await (l.on ? removeFromOwnList(l.id, entityId) : addToOwnList(l.id, [{ id: entityId, name: "", type: "", country: null }]))
        .catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      setBusy(null);
      if (!r.ok) { set(l.on); setError(r.error); }
    });
  };
  const row = "flex min-h-14 w-full items-center gap-3 px-3.5 text-left";
  return (
    <>
      {small ? (
        <button type="button" onClick={show} aria-label="Add to a list of your own" title="Add to a list of your own" className="-my-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:text-acc"><ListPlus size={21} aria-hidden /></button>
      ) : <button type="button" onClick={show} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-button border border-cl bg-card px-5 text-[17px] font-semibold"><ListPlus size={21} aria-hidden />Add to a list</button>}
      {open && (
        <Sheet title="Add to your lists" onClose={() => setOpen(false)}>
          <ul className="overflow-hidden rounded-card border border-cl bg-card" aria-busy={pending}>
            {!lists && !error && <li className="h-14 animate-pulse" role="status" aria-label="Loading" />}
            {lists?.map((l) => (
              <li key={l.id} className="border-b border-line">
                <button type="button" role="checkbox" aria-checked={l.on} disabled={busy === l.id} onClick={() => toggle(l)} className={row}>
                  <CategoryTile categoryKey={l.category} look={l} size={36} />
                  <span className="min-w-0 flex-1 py-2 font-medium [overflow-wrap:anywhere]">{l.name}</span>
                  <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-tick border-2 ${l.on ? "border-done bg-done text-white" : "border-ring text-transparent"}`}><Check size={16} weight="bold" /></span>
                </button>
              </li>
            ))}
            <li>
              <Link href={`/make?add=${entityId}`} className={`${row} font-medium text-acc`}>
                <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-tile border border-dashed border-ring"><Plus size={17} weight="bold" /></span>New list
              </Link>
            </li>
          </ul>
          {error && <p role="alert" className="mt-3 px-1 text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        </Sheet>
      )}
    </>
  );
}
