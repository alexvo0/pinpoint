"use client";

import { useState } from "react";
import { X } from "@phosphor-icons/react";
import type { EntityImage } from "@/lib/data";
import { CategoryIcon, CategoryTile } from "@/components/icon";
import { listLook, type ListLook } from "@/lib/categories";

const BUCKET = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/entity-images`;

const pct = (v: number | null) => (v == null ? 50 : v <= 1 ? v * 100 : v);

/**
 * The photo behind the top of the item page, over the category's soft colour, fading out where the name stands.
 * The page shows no credit; tapping the photo opens it large with "Photo by (maker), (licence)".
 */
export function PhotoBackdrop({ image, name }: { image: EntityImage; name: string }) {
  const [open, setOpen] = useState(false);
  const sizes = [...image.sizes].sort((a, b) => a - b);
  const wide = sizes.find((s) => s >= 1200) ?? sizes[sizes.length - 1];
  const narrow = sizes.find((s) => s >= 800) ?? wide;
  const src = (s: number) => `${BUCKET}/${image.storage_path}/${s}.${image.format}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Open the photo of ${name}`}
        className="photo-top absolute inset-x-0 top-0 z-0 block focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_3px_var(--acc)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src(narrow)} srcSet={sizes.map((s) => `${src(s)} ${s}w`).join(", ")} sizes="(min-width: 1000px) 60vw, 100vw"
          alt="" className="h-full w-full object-cover" fetchPriority="high"
          style={{ objectPosition: `${pct(image.focus_x)}% ${pct(image.focus_y)}%` }} />
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Photo of ${name}`} onClick={() => setOpen(false)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-4">
          <button type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close"
            className="absolute right-4 top-4 inline-flex size-11 items-center justify-center rounded-full bg-white/15 text-white"><X size={20} /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src(sizes[sizes.length - 1])} alt={image.title ?? name}
            className="max-h-[78vh] max-w-full rounded-card object-contain" onClick={(e) => e.stopPropagation()} />
          {/* One of our own has no source to name. */}
          {image.source_url && <p className="mt-3 max-w-xl text-center text-xs text-white/75" onClick={(e) => e.stopPropagation()}>
            <a href={image.source_url} target="_blank" rel="noopener noreferrer" className="underline">Photo</a>
            {image.author ? <> by {image.author}</> : null},{" "}
            {image.licence_url ? <a href={image.licence_url} target="_blank" rel="noopener noreferrer" className="underline">{image.licence}</a> : image.licence}
            {image.changes ? <>, {image.changes}</> : null}
          </p>}
        </div>
      )}
    </>
  );
}

/** The round with the category icon beside the name, over a photo. */
export function EntityRound({ categoryKey }: { categoryKey: string | null }) {
  return (
    <span className="relative inline-flex size-[84px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-edge bg-pill">
      <CategoryTile categoryKey={categoryKey} size={42} />
    </span>
  );
}

/** Without a photo: the category icon, or the drawing we have (a country, a circuit), very large behind the name and cut off by the edge. */
export function BigIcon({ image, categoryKey, look, deep }: { image: EntityImage | null; categoryKey: string | null; look?: ListLook | null; deep: string }) {
  const drawn = image?.svg_path ? image : null;
  return (
    <span aria-hidden className={`pointer-events-none absolute opacity-20 ${drawn ? "-bottom-6 -right-6 size-[210px] rotate-[-4deg] desk:bottom-4 desk:right-12 desk:size-[260px]" : "-bottom-11 -right-8 rotate-[-10deg] desk:-bottom-10 desk:right-10 desk:[&>svg]:size-[300px]"}`} style={{ color: deep }}>
      {drawn ? (
        <svg viewBox={drawn.svg_viewbox ?? "0 0 100 100"} className="size-full">
          <path d={drawn.svg_path!} fill={drawn.kind === "shape" ? "currentColor" : "none"} stroke="currentColor"
            strokeWidth={drawn.kind === "outline" ? 7 : 0} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : <CategoryIcon name={listLook(categoryKey, look).icon} size={230} />}
    </span>
  );
}
