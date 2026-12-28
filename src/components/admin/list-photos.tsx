"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CaretLeft, Check, MagnifyingGlass } from "@phosphor-icons/react";
import { findPhotos, type FreePhoto } from "@/lib/commons";
import { Card, primary, secondary } from "@/components/admin/ui";

type Thing = { id: string; name: string; type: string; qid: string | null };

/** All things of a list without a photo, each with the best few to pick from. */
export function ListPhotos({ id, name, things, open }: { id: string; name: string; things: Thing[]; open: number }) {
  const [picked, setPicked] = useState<Record<string, string>>({}), n = Object.keys(picked).length;
  return (
    <>
      <Link href={`/admin/lists/${id}`} className={secondary}><CaretLeft size={16} aria-hidden />{name}</Link>
      <h1 className="mt-4 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Photos</h1>
      <p className="mb-5 text-mut">{open} without one. Tap the best, or leave it.</p>
      <Card><ul>{things.slice(0, 8).map((t) => <Row key={t.id} t={t} on={picked[t.id]} pick={(p) => setPicked((was) => { const next = { ...was }; if (next[t.id] === p) delete next[t.id]; else next[t.id] = p; return next; })} />)}</ul></Card>
      <div className="sticky bottom-4 mt-4 flex justify-center"><button type="button" disabled={!n} className={`${primary} shadow-lg`}>{n ? `Save ${n} ${n === 1 ? "photo" : "photos"}` : "Save"}</button></div>
    </>
  );
}
function Row({ t, on, pick }: { t: Thing; on?: string; pick: (id: string) => void }) {
  const [photos, setPhotos] = useState<FreePhoto[] | null>(null);
  useEffect(() => { let live = true; findPhotos(t.name, t.qid).then((f) => { if (live) setPhotos(f.photos.slice(0, 4)); }, () => { if (live) setPhotos([]); }); return () => { live = false; }; }, [t]);
  return (
    <li className="grid gap-2.5 border-b border-line px-4 py-3.5 last:border-b-0 desk:grid-cols-[240px_minmax(0,1fr)] desk:items-center">
      <span className="flex items-center justify-between gap-2"><Link href={`/admin/things/${t.id}`} className="min-w-0 truncate font-medium">{t.name}</Link>
        <button type="button" aria-label={`Search more photos of ${t.name}`} className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><MagnifyingGlass size={18} aria-hidden /></button></span>
      {photos && !photos.length ? <p className="text-mut">Nothing free found</p> : (
        <span className="flex gap-2 overflow-x-auto [scrollbar-width:none]">{(photos ?? [null, null, null]).map((p, i) => p ? (
          <button key={p.id} type="button" aria-label={p.title} aria-pressed={on === p.id} onClick={() => pick(p.id)} className={`relative h-[92px] w-[138px] shrink-0 overflow-hidden desk:h-[120px] desk:w-[180px] rounded-tabs bg-[var(--sea)] ${on === p.id ? "border-3 border-acc" : on ? "opacity-45" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.thumb} alt="" className="h-full w-full object-cover" />
            {on === p.id && <span className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-[var(--acc)] text-card"><Check size={16} weight="bold" aria-hidden /></span>}
          </button>) : <span key={i} className="h-[92px] w-[138px] shrink-0 rounded-tabs bg-bg" />)}</span>
      )}
    </li>
  );
}
