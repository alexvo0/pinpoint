"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "@phosphor-icons/react";
import { matchNames, swapOnOwnList } from "@/app/own-list-actions";
import { CategoryTile } from "@/components/icon";
import { Line } from "@/components/make/add-things";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { Found } from "@/lib/own-lists";

const row = "flex min-h-14 w-full items-center gap-3 border-b border-line px-4 text-left last:border-b-0 hover:bg-bg disabled:opacity-50";

/** What a pasted name can be, to pick from. Without `options` they are looked up. */
export function WhichSheet({ name, options, pending = false, error = null, onPick, onClose }: {
  name: string; options?: Found[]; pending?: boolean; error?: string | null; /** Null: it stays as it was typed. */ onPick: (f: Found | null) => void; onClose: () => void;
}) {
  const [found, setFound] = useState<Found[] | null>(options ?? null), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (options) return;
    let live = true;
    matchNames([name]).then((r) => { if (live) { if (r.ok) setFound(r.data.rows[0]?.exact ?? r.data.rows[0]?.like ?? []); else setFailed(true); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [name, options]);
  return (
    <Sheet title={`Which one is “${name}”?`} onClose={onClose}>
      {!found && !failed && <div role="status" aria-label="Loading" className="h-28 animate-pulse rounded-card bg-segb/60" />}
      <div className="overflow-hidden rounded-card border border-edge bg-card empty:hidden">
        {found?.map((f) => <button key={f.id} type="button" disabled={pending} onClick={() => onPick(f)} className={row}><CategoryTile categoryKey={f.type} size={32} /><Line p={f} /><Plus size={18} weight="bold" className="shrink-0 text-tk" aria-hidden /></button>)}
        {(found || failed) && <button type="button" disabled={pending} onClick={() => onPick(null)} className={row}>
          <span className="min-w-0 flex-1 py-2"><span className="block font-medium [overflow-wrap:anywhere]">Keep “{name}” as it is</span><span className="block text-sm text-mut">Your own words</span></span></button>}
      </div>
      {(failed || error) && <p role="alert" className="mt-3 px-1 text-sm font-medium text-bad">{error ?? "The others didn’t load. Try again in a moment."}</p>}
    </Sheet>
  );
}

/** "Which one?" below a name on your list. */
export function WhichOne({ listId, id, name }: { listId: string; id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [error, setError] = useState<string | null>(null), [pending, start] = useTransition();
  const pick = (f: Found | null) => start(async () => {
    const r = await swapOnOwnList(listId, id, f).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    setOpen(false);
    if (f) showToast({ title: `It is ${f.name}` });
    router.refresh();
  });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="tap-tall relative -mt-2 mb-2.5 block w-fit text-sm font-medium text-acc">Which one?</button>
      {open && <WhichSheet name={name} pending={pending} error={error} onPick={pick} onClose={() => setOpen(false)} />}
    </>
  );
}
