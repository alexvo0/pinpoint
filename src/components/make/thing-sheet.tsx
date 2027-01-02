"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowsLeftRight, Camera, CaretRight, ImageSquare, LockSimple, PencilSimple, Trash, X } from "@phosphor-icons/react";
import { myPhotosOf, noteOnOwnList, removeListPhoto, swapOnOwnList } from "@/app/own-list-actions";
import { AddThings } from "@/components/make/add-things";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { category } from "@/lib/categories";
import { momentsLine, readMoments } from "@/lib/log-lines";
import { listPhoto, MAX_PHOTOS, type OwnList, type OwnRow, type Pick } from "@/lib/own-lists";
import { addPhotoToList } from "@/lib/own-photos";

const line = "flex min-h-14 w-full items-center gap-3 border-b border-line px-4 text-left last:border-b-0 hover:bg-bg focus-visible:-outline-offset-2 disabled:opacity-50";
const tile = "flex h-[88px] min-w-[104px] flex-1 flex-col items-center justify-center gap-1 rounded-tile border border-dashed border-ring text-center text-sm font-medium text-acc disabled:opacity-50";
const FAIL = "No connection. Try again.";

/** One thing on a list you make: your tip and photos there, your own log, and what to do when it is the wrong one. Everything saves by itself. */
export function ThingSheet({ r, list, inRow = false, onLog, onName, onOff, onClose }: { r: OwnRow; list: OwnList; /** On a computer it stands unfolded below its row. */ inRow?: boolean; onLog: () => void; onName: () => void; onOff: () => void; onClose: () => void }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [tip, setTip] = useState(r.note ?? ""), kept = useRef(r.note ?? "");
  const [logged, setLogged] = useState<string[]>([]), [pick, setPick] = useState(false), [swap, setSwap] = useState(false);
  const [error, setError] = useState<string | null>(null), [busy, start] = useTransition();
  useEffect(() => { let live = true; myPhotosOf(r.id).then((p) => { if (live) setLogged(p); }, () => {}); return () => { live = false; }; }, [r.id]);

  // On leaving the field and on closing, whichever comes first.
  const saveTip = async () => {
    const next = tip.trim(), before = kept.current;
    if (next === before) return;
    kept.current = next;
    const s = await noteOnOwnList(list.id, r.id, next).catch(() => ({ ok: false as const, error: FAIL }));
    if (!s.ok) { kept.current = before; setError(s.error); showToast({ title: "Your note wasn\u2019t saved", line: s.error }); }
  };
  const close = () => { void saveTip(); onClose(); };
  const add = (files: Blob[]) => start(async () => {
    setError(null);
    for (const f of files.slice(0, MAX_PHOTOS - r.photos.length)) {
      const wrong = await addPhotoToList(list.id, r.id, f);
      if (wrong) { setError(wrong); break; }
    }
    setPick(false);
    router.refresh();
  });
  const fromLog = (url: string) => start(async () => {
    const blob = await fetch(url).then((x) => (x.ok ? x.blob() : null), () => null);
    if (blob) add([blob]); else setError("That photo could not be read.");
  });
  const off = (id: string) => start(async () => { const x = await removeListPhoto(id).catch(() => ({ ok: false as const, error: FAIL })); if (!x.ok) setError(x.error); });
  const other = (picks: Pick[]) => start(async () => {
    const x = await swapOnOwnList(list.id, r.id, picks[0]).catch(() => ({ ok: false as const, error: FAIL }));
    if (!x.ok) return setError(x.error);
    showToast({ title: `It is ${picks[0].name} now`, line: "Your note and photos came along" });
    onClose();
  });
  const maker = list.role === "maker";
  const been = readMoments(r.moments), room = r.photos.length < MAX_PHOTOS, log = been.length ? momentsLine(been) || "Logged" : null;
  if (swap) return (
    <Sheet title="Which one is it?" sub={`In the place of ${r.name}`} onClose={inRow ? () => setSwap(false) : close}>
      <div className="min-h-[46dvh]"><AddThings one list={list.name} kind={list.category} has={(p) => p.id === r.id || list.rows.some((x) => x.id === p.id)} pending={busy} onAdd={other} /></div>
      {error && <p role="alert" className="mt-3 px-1 text-sm font-medium text-bad">{error}</p>}
    </Sheet>
  );
  const act = "tap-tall relative inline-flex min-h-9 items-center gap-1.5 hover:text-ink disabled:opacity-50";
  const mine = (
    <>
      <label className="block"><span className="mb-1 block text-sm font-medium text-mut">{maker ? "Your note" : "A note"}, for everybody who sees the list</span>
        <textarea rows={inRow ? 1 : 3} maxLength={200} value={tip} onChange={(e) => setTip(e.target.value)} onBlur={() => void saveTip()} placeholder="Why it is worth it, or when to go"
          className={`w-full rounded-tile border border-cl bg-card px-3 py-2.5 text-base placeholder:text-mut ${inRow ? "resize-none [field-sizing:content]" : ""}`} /></label>
      {maker && <div className="mt-2 flex gap-2 overflow-x-auto [scrollbar-width:none]">
        {r.photos.map((p, i) => (
          <span key={p.id} className="relative h-[88px] w-[104px] shrink-0 overflow-hidden rounded-tile bg-segb">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={listPhoto(p.path, true)} alt={`Photo ${i + 1} of ${r.name}`} className="size-full object-cover" />
            <button type="button" disabled={busy} onClick={() => off(p.id)} aria-label={`Take photo ${i + 1} off`} className="absolute right-0 top-0 grid size-11 place-items-center"><span className="grid size-7 place-items-center rounded-full bg-black/60 text-white"><X size={14} weight="bold" aria-hidden /></span></button>
          </span>
        ))}
        {room && <button type="button" disabled={busy} onClick={() => file.current?.click()} className={`${tile} ${inRow ? "flex-none" : ""}`}><Camera size={22} aria-hidden />{busy ? "Adding" : "Add a photo"}</button>}
        {room && logged.length > 0 && <button type="button" disabled={busy} aria-expanded={pick} onClick={() => setPick(!pick)} className={`${tile} ${inRow ? "flex-none" : ""}`}><ImageSquare size={22} aria-hidden />From your log</button>}
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { add([...e.target.files ?? []]); e.target.value = ""; }} />
      </div>}
      {pick && room && (
        <ul aria-label="Photos from your log" className="mt-2 flex gap-2 overflow-x-auto rounded-tile bg-segb p-2 [scrollbar-width:none]">
          {logged.map((u, i) => (
            <li key={u} className="shrink-0"><button type="button" disabled={busy} onClick={() => fromLog(u)} aria-label={`Show photo ${i + 1} from your log on this list`} className="block size-[72px] overflow-hidden rounded-[10px] disabled:opacity-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" className="size-full object-cover" /></button></li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 px-1 text-sm font-medium text-bad">{error}</p>}
    </>
  );
  if (inRow) return (
    <div>{mine}
      <div className="mt-3 flex flex-wrap gap-x-5 text-[15px] font-medium text-mut">
        <button type="button" onClick={() => { void saveTip(); onLog(); }} className={act}><LockSimple size={17} aria-hidden />{log ?? "Log it"}</button>
        {maker && <button type="button" onClick={() => { void saveTip(); setError(null); setSwap(true); }} className={act}><ArrowsLeftRight size={17} aria-hidden />Swap</button>}
        {maker && r.mine && <button type="button" onClick={() => { void saveTip(); onName(); }} className={act}><PencilSimple size={17} aria-hidden />Name and place</button>}
        <button type="button" disabled={busy} onClick={() => { onClose(); onOff(); }} className={act}><Trash size={17} aria-hidden />Take off</button>
      </div>
    </div>
  );
  return (
    <Sheet title={r.name} sub={r.kind ? r.kind[0].toUpperCase() + r.kind.slice(1) : category(r.type).label} onClose={close}>
      {mine}
      <div className="mt-4 overflow-hidden rounded-card border border-edge bg-card">
        <button type="button" onClick={() => { close(); onLog(); }} className={line}><LockSimple size={20} className="shrink-0 text-mut" aria-hidden /><span className="flex-1 font-medium">Your own log</span><span className="max-w-[52%] truncate text-[15px] text-mut">{log ?? "Not yet"}</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></button>
        {maker && r.mine && <button type="button" onClick={() => { close(); onName(); }} className={line}><PencilSimple size={20} className="shrink-0 text-mut" aria-hidden /><span className="flex-1 font-medium">Name and place</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></button>}
        {maker && <button type="button" onClick={() => { void saveTip(); setError(null); setSwap(true); }} className={line}><ArrowsLeftRight size={20} className="shrink-0 text-mut" aria-hidden /><span className="flex-1 font-medium">This is another one</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></button>}
      </div>
      <button type="button" disabled={busy} onClick={() => { onClose(); onOff(); }} className="mt-2 min-h-11 w-full font-medium text-bad">Take it off this list</button>
    </Sheet>
  );
}
