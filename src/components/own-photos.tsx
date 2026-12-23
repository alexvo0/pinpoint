"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Plus, X } from "@phosphor-icons/react";
import { createClient } from "@/lib/supabase/client";
import type { OwnPhoto } from "@/lib/data";

const MAX = 1600;

/** Shrinks a photo in the browser to at most 1600 px as WebP, which also drops its location data. */
async function shrink(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * k), height = Math.round(bmp.height * k);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  c.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/webp", 0.82));
  if (!blob) throw new Error("Could not read this photo.");
  return { blob, width, height };
}

/**
 * Your own photos of a thing: a row of squares below your log, a plus at the end. A tap opens one large, with Remove.
 * Files go to the private log-photos bucket under your own folder.
 */
export function OwnPhotos({ photos, logId, name }: { photos: OwnPhoto[]; logId: string | null; name: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<OwnPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const add = (files: FileList | null) => {
    if (!files?.length || !logId) return;
    setError(null);
    start(async () => {
      const supabase = createClient();
      const { data: claims } = await supabase.auth.getClaims();
      const uid = claims?.claims?.sub;
      if (typeof uid !== "string") { setError("Sign in to add photos."); return; }
      let pos = photos.length;
      for (const f of [...files].slice(0, 10)) {
        try {
          const { blob, width, height } = await shrink(f);
          const path = `${uid}/${logId}/${crypto.randomUUID()}.webp`;
          const up = await supabase.storage.from("log-photos").upload(path, blob, { contentType: "image/webp" });
          if (up.error) throw up.error;
          const ins = await supabase.from("log_photos").insert({ log_id: Number(logId), storage_path: path, width, height, position: pos++ });
          if (ins.error) { await supabase.storage.from("log-photos").remove([path]); throw ins.error; }
        } catch {
          setError("One photo could not be added.");
        }
      }
      router.refresh();
    });
  };

  const remove = (p: OwnPhoto) => start(async () => {
    const supabase = createClient();
    const del = await supabase.from("log_photos").delete().eq("id", Number(p.id));
    if (del.error) { setError("Could not remove it."); return; }
    await supabase.storage.from("log-photos").remove([p.path]);
    setOpen(null);
    router.refresh();
  });

  if (!logId && !photos.length) return null;
  return (
    <section className="mt-3" aria-label="Your photos">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:px-0">
        {photos.map((p) => (
          <button key={p.id} type="button" onClick={() => setOpen(p)} aria-label={`Open your photo of ${name}`}
            className="size-[92px] shrink-0 overflow-hidden rounded-[18px] border border-cl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
          </button>
        ))}
        {logId && (
          <button type="button" onClick={() => input.current?.click()} disabled={busy} aria-label="Add photos"
            className={`shrink-0 border border-cl bg-card text-[var(--acc)] disabled:opacity-50 ${photos.length ? "grid size-[92px] place-items-center rounded-[18px]" : "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[15px] font-medium"}`}>
            {photos.length ? <Plus size={26} /> : <><Camera size={19} aria-hidden />Add photos</>}
          </button>
        )}
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>
      {busy && <p className="mt-1 text-sm text-mut">Working on it…</p>}
      {error && <p className="mt-1 text-sm text-[var(--motor-deep)]">{error}</p>}
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Your photo of ${name}`} onClick={() => setOpen(null)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(null); }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-4">
          <button type="button" autoFocus onClick={() => setOpen(null)} aria-label="Close"
            className="absolute right-4 top-4 inline-flex size-11 items-center justify-center rounded-full bg-white/15 text-white"><X size={20} /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={open.url} alt={`Your photo of ${name}`} className="max-h-[78vh] max-w-full rounded-card object-contain" onClick={(e) => e.stopPropagation()} />
          <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); remove(open); }}
            className="mt-4 min-h-11 rounded-full bg-white/15 px-5 text-white disabled:opacity-50">Remove</button>
        </div>
      )}
    </section>
  );
}
