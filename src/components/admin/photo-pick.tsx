"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Crop, ImageSquare, Trash, X } from "@phosphor-icons/react";
import { savePhoto } from "@/app/admin/actions";
import { uploadThingPhoto } from "@/lib/own-photos";
import type { AdminEntity, Result } from "@/lib/admin-types";
import { Panel } from "@/components/panel";
import { useAct } from "@/components/admin/shell";
import { Card, primary, secondary } from "@/components/admin/ui";

const BUCKET = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/entity-images`;
const share = (v: number) => Math.min(1, Math.max(0, v));
type Point = { x: number; y: number };

/** The top of a thing's page, small: what a photo becomes in the app. With `move` it is dragged, or moved with the arrow keys. */
function AsInApp({ src, at, name, move, failed }: { src: string; at: Point; name: string; move?: (p: Point) => void; failed?: () => void }) {
  const img = useRef<HTMLImageElement>(null), from = useRef<Point & { px: number; py: number } | null>(null);
  /** How much of the photo is out of sight, in px. */
  const spare = () => {
    const i = img.current!, k = Math.max(i.clientWidth / i.naturalWidth, i.clientHeight / i.naturalHeight);
    return { x: i.naturalWidth * k - i.clientWidth, y: i.naturalHeight * k - i.clientHeight };
  };
  const by = (start: Point, dx: number, dy: number) => { const s = spare(); move?.({ x: s.x > 1 ? share(start.x - dx / s.x) : start.x, y: s.y > 1 ? share(start.y - dy / s.y) : start.y }); };
  const step: Record<string, [number, number]> = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] };
  return (
    <div className={`relative aspect-[390/250] w-full overflow-hidden bg-[var(--sea)] ${move ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
      {...(move && {
        tabIndex: 0, role: "group", "aria-label": "Drag the photo, or use the arrow keys",
        onPointerDown: (e: React.PointerEvent) => { from.current = { px: e.clientX, py: e.clientY, ...at }; e.currentTarget.setPointerCapture(e.pointerId); },
        onPointerMove: (e: React.PointerEvent) => { const f = from.current; if (f) by(f, e.clientX - f.px, e.clientY - f.py); },
        onPointerUp: () => { from.current = null; }, onPointerCancel: () => { from.current = null; },
        onKeyDown: (e: React.KeyboardEvent) => { const s = step[e.key]; if (s) { e.preventDefault(); by(at, ...s); } },
      })}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={img} src={src} alt={name} draggable={false} onError={failed} className="h-full w-full object-cover" style={{ objectPosition: `${at.x * 100}% ${at.y * 100}%` }} />
    </div>
  );
}

/** The photo of a thing: put one there, crop it, or take it off. Saves by itself, apart from the form beside it. */
export function PhotoCard({ id, name, photo }: { id: string; name: string; photo: AdminEntity["photo"] }) {
  const { act, pending } = useAct();
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  /** `file` is empty when the photo that is there gets another crop. */
  const [cut, setCut] = useState<Point & { src: string; file: File | null } | null>(null);
  const [bad, setBad] = useState(false);
  const now = photo && `${BUCKET}/${photo.path}/${photo.size}.${photo.format}`;
  const src = cut?.src;
  useEffect(() => () => { if (src?.startsWith("blob:")) URL.revokeObjectURL(src); }, [src]);

  const start = (next: NonNullable<typeof cut>) => { setBad(false); setCut(next); };
  const save = () => {
    if (!cut) return;
    act(async (): Promise<Result> => {
      if (!cut.file) return savePhoto(id, { x: cut.x, y: cut.y });
      const up = await uploadThingPhoto(id, cut.file);
      return up ? savePhoto(id, { ...up, x: cut.x, y: cut.y }) : { ok: false, error: "That photo could not be saved. Try again." };
    }, "Saved", { then: () => box.current?.close() });
  };
  return (
    <Card className="overflow-hidden">
      <h2 className="px-4 pb-2 pt-4 text-sm font-medium text-mut">Photo</h2>
      {now && <AsInApp src={now} at={photo} name={name} />}
      <div className="flex flex-wrap gap-2 p-4 pt-3">
        <button type="button" disabled={pending} onClick={() => input.current?.click()} className={secondary}><ImageSquare size={18} aria-hidden />{now ? "Change" : "Add a photo"}</button>
        {now && <button type="button" disabled={pending} onClick={() => start({ src: now, file: null, x: photo.x, y: photo.y })} className={secondary}><Crop size={18} aria-hidden />Crop</button>}
        {now && <button type="button" disabled={pending} aria-label="Take the photo off" title="Take the photo off" onClick={() => act(() => savePhoto(id, null), "The photo is off")} className={secondary}><Trash size={18} aria-hidden /></button>}
      </div>
      <input ref={input} type="file" accept="image/*" hidden aria-label={`Photo of ${name}`} onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) start({ src: URL.createObjectURL(file), file, x: 0.5, y: 0.5 });
      }} />
      {cut && createPortal(
        <Panel shown ref={box} onClose={() => setCut(null)} aria-label={`Photo of ${name}`} className="desk:w-[520px]! desk:max-w-[92vw]!">
          <div className="flex items-center justify-between gap-3 pb-2 pl-4 pr-2 pt-1 desk:pt-3"><h2 className="heading">In the app</h2>
            <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="inline-flex size-11 items-center justify-center text-mut"><X size={20} aria-hidden /></button></div>
          {bad ? <p role="alert" className="px-4 py-14 text-center text-mut">This file can&rsquo;t be opened as a photo.</p> : (
            <div className="mx-4 overflow-hidden rounded-card"><AsInApp src={cut.src} at={cut} name={name} move={(p) => setCut({ ...cut, ...p })} failed={() => setBad(true)} /></div>
          )}
          <div className="grid gap-3 px-4 pb-5 pt-3">
            {!bad && <p className="text-center text-sm text-mut">Drag to choose what stays in sight</p>}
            <button type="button" disabled={pending || bad} onClick={save} className={primary}>{pending ? "Saving" : "Save"}</button>
          </div>
        </Panel>, document.body)}
    </Card>
  );
}
