"use client";

import { useState } from "react";
import Link from "next/link";
import { Images } from "@phosphor-icons/react";
import { Sheet } from "@/components/profile/sheet";
import { listPhoto } from "@/lib/own-lists";
import { useOpen } from "@/lib/open-ticks";

/** A photo its maker shows with a thing on a list: small in a row, or large on a visual list. A tap opens all of them with the whole tip. */
export function ThingPhoto({ photos, name, tip, href, large = false }: { photos: string[]; name: string; tip: string | null; href: string; large?: boolean }) {
  const [open, setOpen] = useState(false), look = useOpen();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`${photos.length > 1 ? `${photos.length} photos` : "Photo"} of ${name}`}
        className={large ? "relative block aspect-[3/2] w-full overflow-hidden bg-segb focus-visible:-outline-offset-2" : "my-3 size-14 shrink-0 overflow-hidden rounded-tile bg-segb"}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={listPhoto(photos[0], !large)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        {large && photos.length > 1 && <span aria-hidden className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[13px] font-medium text-white"><Images size={15} />{photos.length}</span>}
      </button>
      {open && (
        <Sheet title={name} onClose={() => setOpen(false)}>
          <ul className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
            {photos.map((p, i) => (
              <li key={p} className={`shrink-0 snap-center ${photos.length > 1 ? "w-[88%]" : "w-full"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={listPhoto(p)} alt={`${name}, photo ${i + 1}`} className="max-h-[52dvh] w-full rounded-card bg-segb object-cover" />
              </li>
            ))}
          </ul>
          {tip && <p className="mt-3 px-1 [overflow-wrap:anywhere]">{tip}</p>}
          {!look && <Link href={href} onClick={() => setOpen(false)} className="mt-1 inline-flex min-h-11 items-center px-1 font-medium text-acc">More about {name}</Link>}
        </Sheet>
      )}
    </>
  );
}

/** What its maker says about a thing: two lines in a row, a tap shows all of it. */
export function Tip({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  return <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={`relative -mt-2.5 mb-3 w-full text-left text-sm leading-snug text-mut [overflow-wrap:anywhere] ${all ? "block" : "line-clamp-2"}`}>{text}</button>;
}
