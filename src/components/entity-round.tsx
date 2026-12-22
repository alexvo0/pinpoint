"use client";

import { useState } from "react";
import { X } from "@phosphor-icons/react";
import type { EntityImage } from "@/lib/data";
import { CategoryTile } from "@/components/icon";

const BUCKET = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/entity-images`;

/**
 * The round beside the name: our own photo, a drawn outline or shape, or the category icon.
 * The credit is not on the page; tapping the photo opens it large with maker and licence.
 */
export function EntityRound({ image, categoryKey, name, deep, size = 88 }: {
  image: EntityImage | null; categoryKey: string | null; name: string; deep: string; size?: number;
}) {
  const [open, setOpen] = useState(false);
  const round = "shrink-0 overflow-hidden rounded-full border border-cl bg-card";

  if (!image) {
    return <span className={`${round} inline-flex items-center justify-center`} style={{ width: size, height: size }}><CategoryTile categoryKey={categoryKey} size={size * 0.5} /></span>;
  }
  if (image.kind !== "photo" || !image.storage_path) {
    return (
      <span className={`${round} inline-flex items-center justify-center p-3`} style={{ width: size, height: size }}>
        <svg viewBox={image.svg_viewbox ?? "0 0 100 100"} className="h-full w-full" role="img" aria-label={`Drawing of ${name}`}>
          <path d={image.svg_path ?? ""} fill={image.kind === "shape" ? deep : "none"} stroke={deep}
            strokeWidth={image.kind === "outline" ? 3 : 0} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </span>
    );
  }
  const small = Math.min(...image.sizes), large = Math.max(...image.sizes);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Open the photo of ${name}`} className={round} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${BUCKET}/${image.storage_path}/${small}.webp`} alt="" width={size} height={size} className="h-full w-full object-cover" />
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Photo of ${name}`} onClick={() => setOpen(false)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 p-4">
          <button type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close"
            className="absolute right-4 top-4 inline-flex size-11 items-center justify-center rounded-full bg-white/15 text-white"><X size={20} /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${BUCKET}/${image.storage_path}/${large}.webp`} alt={image.title ?? name}
            className="max-h-[78vh] max-w-full rounded-card object-contain" onClick={(e) => e.stopPropagation()} />
          <p className="mt-3 max-w-xl text-center text-xs text-white/75" onClick={(e) => e.stopPropagation()}>
            {image.title ? <>{image.title}, </> : null}
            {image.author ? <>by {image.author}, </> : null}
            {image.licence_url ? <a href={image.licence_url} target="_blank" rel="noopener noreferrer" className="underline">{image.licence}</a> : image.licence}
            {image.changes ? <>, {image.changes}</> : null}.{" "}
            <a href={image.source_url} target="_blank" rel="noopener noreferrer" className="underline">Source ({image.source})</a>
          </p>
        </div>
      )}
    </>
  );
}
