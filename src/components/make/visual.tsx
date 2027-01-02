"use client";

import Link from "next/link";
import { useOptimistic, useState } from "react";
import { Check, ImageSquare, Images, SealCheck, WarningCircle } from "@phosphor-icons/react";
import { changeVisual } from "@/app/own-list-actions";
import { Line, Toggle, useChange, Wrong } from "@/components/make/edit-list";
import { Sheet } from "@/components/profile/sheet";
import { logDate } from "@/lib/log-lines";
import { listPhoto, SPONSORED, VISUAL, visualDone, type OwnList, type Visual } from "@/lib/own-lists";

const card = "overflow-hidden rounded-card border border-edge bg-card";

/** One thing a visual list needs: ready, or what is left and where to do it. */
export function Need({ ok, title, line, go }: { ok: boolean; title: string; line?: string | null; go?: { word: string; to: string | (() => void) } }) {
  const link = "-mr-2 inline-flex min-h-11 items-center px-2 font-semibold text-acc";
  return (
    <li className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-1.5 last:border-b-0">
      <span className={`grid size-6 shrink-0 place-items-center rounded-full ${ok ? "bg-done text-white" : "border-2 border-dashed border-ring"}`}>{ok && <Check size={14} weight="bold" aria-hidden />}<span className="sr-only">{ok ? "Ready" : "Not yet"}</span></span>
      <span className="min-w-0 flex-1 leading-snug"><span className="block font-medium">{title}</span>{line && <span className="block text-sm text-mut">{line}</span>}</span>
      {!ok && go && (typeof go.to === "string" ? <Link href={go.to} className={link}>{go.word}</Link> : <button type="button" onClick={go.to} className={link}>{go.word}</button>)}
    </li>
  );
}

/** Under Advanced settings: large photos on or off, the cover, and whether the maker is paid (Alex, 27 Dec 2026). */
export function VisualLines({ list, visual, only, onLine }: { /** On a computer: the lines without a card, and which of them. */ only?: "look" | "paid"; list: OwnList; visual: Visual; /** To write the line about it. */ onLine: () => void }) {
  const { error, pending, run } = useChange();
  const [v, set] = useOptimistic(visual, (old: Visual, c: Partial<Visual>) => ({ ...old, ...c }));
  const [open, setOpen] = useState<"needs" | "cover" | null>(null), [mine, setMine] = useState(visual.mine);
  const n = v.needs, done = visualDone(n), ready = done.filter(Boolean).length;
  const paid = <Toggle icon={only ? undefined : <SealCheck size={20} />} name="I’m paid for this list" on={v.paid} onClick={() => run(() => changeVisual(list.id, { paid: !v.paid }), null, undefined, () => set({ paid: !v.paid }))} />;
  return (
    <>
      {only === "paid" ? paid : <div className={only ? "border-b border-line" : card}>
        {v.on && n.ready ? <Toggle icon={only ? undefined : <Images size={20} />} name={VISUAL} on onClick={() => run(() => changeVisual(list.id, { on: false }), null, undefined, () => set({ on: false }))} />
          : <Line icon={only ? undefined : <Images size={20} />} name={VISUAL} value={ready === done.length ? "Ready" : `${ready} of ${done.length} ready`} onClick={() => setOpen("needs")} />}
        {v.photos.length > 0 && <Line icon={only ? undefined : <ImageSquare size={20} />} name="Cover" value={v.cover?.name ?? "Choose"} onClick={() => setOpen("cover")} />}
        {!only && paid}
      </div>}
      {v.paid && only !== "look" && <p className={only ? "px-4 py-2 text-sm text-mut" : "-mt-1.5 px-1 text-sm text-mut"}>Shows “{SPONSORED}” with your name</p>}
      <Wrong text={error} />
      {open === "needs" && (
        <Sheet title={VISUAL} sub="Large photos, with your notes below" onClose={() => setOpen(null)}>
          <ul className={card}>
            <Need ok={done[0]} title="A cover photo" line={v.photos.length ? null : "Add photos first"} go={v.photos.length ? { word: "Choose", to: () => setOpen("cover") } : undefined} />
            <Need ok={done[1]} title="One line about it" go={{ word: "Write", to: () => { setOpen(null); onLine(); } }} />
            <Need ok={done[2]} title="5 to 30 things" line={`${n.things} on your list`} go={n.things < 5 ? { word: "Add", to: `/make/${list.id}` } : undefined} />
            <Need ok={done[3]} title="Your name and photo" go={{ word: "Add", to: "/settings" }} />
            <Need ok={done[4]} title="A photo with each thing" line={n.photos ? `${n.photos} to go` : null} go={{ word: "Add", to: `/make/${list.id}` }} />
          </ul>
          {n.ready && !visual.mine && (
            <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3 px-1"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-5 shrink-0 accent-[var(--acc)]" /><span className="text-[15px]">These photos are mine, or I may share them</span></label>
          )}
          <Wrong text={error} />
          <div className="mt-4 flex gap-2 pb-1">
            {v.on ? <button type="button" disabled={pending} onClick={() => run(() => changeVisual(list.id, { on: false }), "Shows as a checklist now", () => setOpen(null))} className="min-h-12 flex-1 rounded-button border border-edge bg-card font-semibold disabled:opacity-50">Turn it off</button>
              : <button type="button" disabled={pending || !n.ready || !mine} onClick={() => run(() => changeVisual(list.id, { mine: true, on: true }), `${list.name} shows large photos now`, () => setOpen(null))} className="btn flex-1 disabled:opacity-50">Turn it on</button>}
            {n.things > 0 && <Link href={`/make/${list.id}/preview`} className="inline-flex min-h-12 items-center rounded-button border border-edge bg-card px-5 font-semibold">Preview</Link>}
          </div>
        </Sheet>
      )}
      {open === "cover" && (
        <Sheet title="Cover" onClose={() => setOpen(null)}>
          <ul className="grid grid-cols-2 gap-2.5 pb-1">
            {v.photos.map((p, i) => (
              <li key={p.id}><button type="button" aria-pressed={v.cover?.id === p.id} aria-label={`Photo ${i + 1}, ${p.name}`} onClick={() => run(() => changeVisual(list.id, { cover: p.id }), null, undefined, () => { set({ cover: p, needs: { ...n, cover: true } }); setOpen(visual.on || visual.cover ? null : "needs"); })}
                className={`relative block aspect-[4/3] w-full overflow-hidden rounded-tile bg-segb ${v.cover?.id === p.id ? "outline-3 outline-offset-2 outline-acc" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={listPhoto(p.path)} alt="" loading="lazy" className="size-full object-cover" />
              </button></li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}

/** "3 Jan" */
const day = (iso: string) => logDate({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) }).replace(/ \d{4}$/, "");

/** Above the things of a visual list that misses something: what, and until when it still shows its large photos. */
export function VisualShort({ list, visual: v }: { list: OwnList; visual: Visual }) {
  if (!v.on || v.needs.ready) return null;
  const { photos } = v.needs;
  const what = photos ? `${photos} ${photos === 1 ? "thing has" : "things have"} no photo` : "Something is missing";
  return (
    <Link href={`/make/${list.id}?tab=settings`} className="mb-3 flex min-h-14 items-center gap-3 rounded-card border border-edge bg-card px-4 py-2.5">
      <WarningCircle size={22} weight="fill" className="shrink-0 text-[var(--cycling-deep)]" aria-hidden />
      <span className="min-w-0 flex-1 leading-snug"><span className="block font-medium">{what}</span>
        <span className="block text-sm text-mut">{v.shows && v.until ? `From ${day(v.until)} it shows as a checklist` : "It shows as a checklist until then"}</span></span>
    </Link>
  );
}
