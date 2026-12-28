"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Check, ImageSquare, MagnifyingGlass, UploadSimple, X } from "@phosphor-icons/react";
import { findPhotos, type Found, type FreePhoto } from "@/lib/commons";
import { Panel } from "@/components/panel";
import { Card, Field, inputClass, primary, secondary } from "@/components/admin/ui";

export type Picked = { src: string; author: string | null; licence: string; own: boolean; x: number; y: number };

/** The top of a thing's page, small: what a photo becomes in the app. Drag to choose what stays in sight. */
function AsInApp({ src, x, y, name, move }: { src: string; x: number; y: number; name: string; move?: (x: number, y: number) => void }) {
  const from = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const keep = (v: number) => Math.min(1, Math.max(0, v));
  return (
    <div className={`relative aspect-[390/250] w-full overflow-hidden bg-[var(--sea)] ${move ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
      onPointerDown={(e) => { if (move) { from.current = { px: e.clientX, py: e.clientY, x, y }; e.currentTarget.setPointerCapture(e.pointerId); } }}
      onPointerMove={(e) => { const f = from.current; if (f && move) move(keep(f.x - (e.clientX - f.px) / 260), keep(f.y - (e.clientY - f.py) / 160)); }}
      onPointerUp={() => { from.current = null; }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={name} draggable={false} className="h-full w-full object-cover" style={{ objectPosition: `${x * 100}% ${y * 100}%` }} />
    </div>
  );
}

export function PhotoGrid({ q, qid, pick, on, most = 9 }: { most?: number; q: string; qid: string | null; pick: (p: FreePhoto) => void; on?: string }) {
  const [got, setGot] = useState<{ q: string; found: Found | null } | null>(null);
  useEffect(() => {
    let live = true;
    findPhotos(q, qid).then((found) => { if (live) setGot({ q, found }); }, () => { if (live) setGot({ q, found: null }); });
    return () => { live = false; };
  }, [q, qid]);
  if (got?.q !== q) return <p role="status" className="py-14 text-center text-mut">Looking for photos</p>;
  if (!got.found) return <p role="alert" className="py-14 text-center text-mut">Wikimedia doesn&rsquo;t answer right now. Try again in a minute.</p>;
  if (!got.found.photos.length) return <p className="py-14 text-center text-mut">No free photo with that name.</p>;
  return (
    <ul className="grid grid-cols-2 gap-2 desk:grid-cols-3">
      {got.found.photos.slice(0, most).map((p) => (
        <li key={p.id} className="last:nth-9:hidden desk:last:nth-9:block">
          <button type="button" onClick={() => pick(p)} aria-pressed={on === p.id} aria-label={p.title} className={`relative block aspect-[3/2] w-full overflow-hidden rounded-tabs bg-[var(--sea)] ${on === p.id ? "outline-3 outline-offset-2 outline-[var(--acc)]" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
            {p.first && <span className="absolute bottom-1.5 left-1.5 rounded-tick bg-card px-2 py-0.5 text-sm font-medium">On Wikipedia</span>}
            {on === p.id && <span className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-[var(--acc)] text-card"><Check size={16} weight="bold" aria-hidden /></span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PhotoCard({ name, qid, now, save }: { name: string; qid: string | null; now: Picked | null; save: (p: Picked | null) => void }) {
  const box = useRef<HTMLDialogElement>(null), file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(name), [q, setQ] = useState(name);
  const [cut, setCut] = useState<Picked | null>(null), [who, setWho] = useState(""), [mine, setMine] = useState(true);
  const start = (p: Picked | null) => { setCut(p); setOpen(true); box.current?.showModal(); };
  const done = (p: Picked | null) => { save(p); box.current?.close(); };
  const ready = !cut?.own || !!who.trim();
  return (
    <Card className="overflow-hidden">
      <h2 className="px-4 pb-2 pt-4 text-sm font-medium text-mut">Photo</h2>
      {now ? (
        <>
          <AsInApp src={now.src} x={now.x} y={now.y} name={name} />
          <p className="truncate px-4 pt-2 text-sm text-mut">{now.author ? `${now.author}, ` : ""}{now.licence}</p>
          <div className="flex flex-wrap gap-2 p-4 pt-2.5">
            <button type="button" onClick={() => start(null)} className={secondary}><ImageSquare size={18} aria-hidden />Change</button>
            <button type="button" onClick={() => start(now)} className={secondary}>Crop</button>
            <button type="button" onClick={() => save(null)} className={secondary}>Remove</button>
          </div>
        </>
      ) : (
        <div className="p-4 pt-1">
          <p className="mb-3 text-mut">None yet. The app shows the icon.</p>
          <button type="button" onClick={() => start(null)} className={secondary}><ImageSquare size={18} aria-hidden />Choose a photo</button>
        </div>
      )}
      <Panel ref={box} onClose={() => setOpen(false)} aria-label={`Photo of ${name}`} className="desk:w-[720px]! desk:max-w-[92vw]!">
        {open && !cut && (
          <div className="grid gap-3 px-4 pb-5 pt-2 desk:p-5">
            <div className="flex items-center justify-between gap-3"><h2 className="heading">Choose a photo</h2>
              <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="inline-flex size-11 items-center justify-center text-mut"><X size={20} aria-hidden /></button></div>
            <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) setQ(typed.trim()); }} className="flex gap-2">
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-full border border-edge bg-pill px-3 text-mut focus-within:border-acc"><MagnifyingGlass size={18} aria-hidden /><span className="sr-only">Search photos</span>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none" /></label>
            </form>
            <PhotoGrid q={q} qid={q === name ? qid : null} pick={(p) => setCut({ src: p.large, author: p.author, licence: p.licence, own: false, x: 0.5, y: 0.5 })} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => file.current?.click()} className={secondary}><UploadSimple size={18} aria-hidden />Use your own</button>
              <p className="text-sm text-mut">Free to use, from Wikimedia</p>
            </div>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setCut({ src: URL.createObjectURL(f), author: null, licence: "", own: true, x: 0.5, y: 0.5 }); }} />
          </div>
        )}
        {open && cut && (
          <div className="pb-5">
            <div className="flex items-center gap-1 px-2 pb-1 pt-1 desk:pt-3"><button type="button" aria-label="Back to the photos" onClick={() => setCut(null)} className="inline-flex size-11 items-center justify-center"><ArrowLeft size={20} aria-hidden /></button>
              <h2 className="heading">How it looks in the app</h2></div>
            <div className="relative mx-4 overflow-hidden rounded-card desk:mx-auto desk:w-[440px]">
              <AsInApp src={cut.src} x={cut.x} y={cut.y} name={name} move={(x, y) => setCut({ ...cut, x, y })} />
            </div>
            <p className="px-4 pt-2 text-center text-sm text-mut">Drag to choose what stays in sight</p>
            <div className="mx-auto grid max-w-[472px] gap-3 px-4 pt-3">
              {cut.own ? (
                <>
                  <div role="group" aria-label="Whose photo is it?" className="grid grid-cols-2 gap-2">
                    {([[true, "I took it"], [false, "I got permission"]] as const).map(([v, t]) => (
                      <button key={t} type="button" aria-pressed={mine === v} onClick={() => setMine(v)} className={`min-h-11 rounded-tabs border px-3 font-medium ${mine === v ? "ticked" : "border-cl bg-card"}`}>{t}</button>
                    ))}
                  </div>
                  <Field label={mine ? "Your name, as it shows with the photo" : "Who gave permission"}><input value={who} onChange={(e) => setWho(e.target.value)} className={inputClass} /></Field>
                </>
              ) : <p className="flex items-center gap-2 text-[15px] text-mut"><Camera size={18} aria-hidden /><span className="min-w-0 truncate">{cut.author ?? "No name needed"}, {cut.licence}</span></p>}
              <button type="button" disabled={!ready} onClick={() => done(cut.own ? { ...cut, author: who.trim(), licence: mine ? "own photo" : "with permission" } : cut)} className={primary}>Use this photo</button>
            </div>
          </div>
        )}
      </Panel>
    </Card>
  );
}
