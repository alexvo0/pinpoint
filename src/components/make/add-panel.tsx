"use client";

import { useRef, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { Check, Plus } from "@phosphor-icons/react";
import { setTick } from "@/app/actions";
import { addToOwnList, bringIn, saveOwnList } from "@/app/own-list-actions";
import { AddThings } from "@/components/make/add-things";
import { Ideas } from "@/components/make/ideas";
import { Panel } from "@/components/panel";
import { countWord } from "@/lib/categories";
import { KINDS, pickKey, type Pick } from "@/lib/own-lists";
import { keepAndSend } from "@/lib/waiting";

type For = { id: string; name: string; /** What is on it. */ category: string | null; /** Ids of what is on it, as far as this page knows. */ on: string[]; /** Yours, and nothing is on it: then its first things say what it is of. */ empty?: boolean };

/** Add to a list of your own, or to one you may put things on, without editing it: a pop-up that stays open for several in a row. */
export function AddTo({ list, className = "bg-tint text-tk", label = "Add", file = false }: { list: For; className?: string; label?: string; /** Opens with bringing in a file. */ file?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`tap-tall relative flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${className}`}>{!file && <Plus size={16} weight="bold" aria-hidden />}{file ? "Bring in a file" : label}</button>
      {open && <AddPanel list={list} file={file} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddPanel({ list, file, onClose }: { list: For; file: boolean; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), path = usePathname();
  const [added, setAdded] = useState<Set<string>>(() => new Set(list.on));
  const [last, setLast] = useState<{ ids: string[]; name: string } | null>(null), [been, setBeen] = useState(false);
  const [error, setError] = useState<string | null>(null), [typing, setTyping] = useState(false), [pending, start] = useTransition();
  const has = (p: Pick) => added.has(pickKey(p));
  const add = (picks: Pick[]) => start(async () => {
    setError(null);
    const r = await addToOwnList(list.id, picks).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    const kinds = new Set(picks.map((p) => p.type));
    if (list.empty && (!list.category || list.category === "other") && kinds.size === 1 && picks[0].type && picks[0].type !== "other") await saveOwnList(list.id, { category: picks[0].type }).catch(() => null);
    // By the id it has now as well: a place that somebody else added before is found as a thing next time.
    setAdded((old) => new Set([...old, ...picks.map(pickKey), ...r.data.ids]));
    setLast({ ids: r.data.ids, name: picks.length === 1 ? picks[0].name : `${picks.length} things` }); setBeen(false);
  });
  const bring = async (picks: Pick[]) => {
    const r = await bringIn(list.id, picks).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return r.error;
    setError(null); setLast(null); setAdded((old) => new Set([...old, ...picks.map(pickKey), ...r.data.ids]));
    return null;
  };
  const tick = () => start(async () => {
    const id = last!.ids[0];
    const r = await keepAndSend({ entity: id, name: last!.name, way: null, log: null }, (key) => setTick(id, true, path, key)).catch(() => ({ ok: false }));
    if (r === "waiting" || r.ok) setBeen(true); else setError("That could not be logged. Try again.");
  });
  return (
    <Panel shown ref={box} aria-label={`Add to ${list.name}`} onClose={onClose}>
      <div className="px-4 pb-4 pt-2 desk:pt-4">
        <div className="mb-1.5 flex min-h-11 items-center justify-between gap-3">
          <h2 className="min-w-0 truncate font-display text-xl font-semibold tracking-[-0.02em]">Add to {list.name}</h2>
          <button type="button" onClick={() => box.current?.close()} className="-mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-[15px] font-semibold text-acc">Done</button>
        </div>
        <div className="max-h-[66dvh] overflow-y-auto overscroll-contain">
          <AddThings stay file={file} list={list.name} kind={list.category} hint={KINDS.find((k) => k.category === list.category)?.add} has={has} pending={pending} onAdd={add} onBring={bring} onBrought={() => box.current?.close()} onTyping={setTyping} />
          {!typing && <Ideas name={list.name} has={has} onAdd={(p) => add([p])} show={5} pending={pending} />}
        </div>
        {error ? <p role="alert" className="mt-3 px-1 text-sm font-medium text-bad">{error}</p> : last && (
          <p role="status" className="mt-2 flex min-h-11 items-center gap-2 px-1 text-[15px]">
            <Check size={17} weight="bold" className="shrink-0 text-tk" aria-hidden /><span className="min-w-0 flex-1 truncate">{last.name} {last.ids.length > 1 ? "are" : "is"} on your list</span>
            {last.ids.length === 1 && <button type="button" disabled={pending || been} onClick={tick} className="min-h-11 shrink-0 font-semibold text-acc disabled:text-mut">{been ? "Ticked" : countWord(list.category) === "visited" ? "Been there" : "Tick it too"}</button>}
          </p>
        )}
      </div>
    </Panel>
  );
}
