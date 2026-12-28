"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Camera } from "@phosphor-icons/react";
import { setPhoto } from "@/app/profile-actions";
import { Round } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { createClient } from "@/lib/supabase/client";

const SIDE = 512;

/** Cuts the middle square out of a photo, as a JPEG of 512 px. This also drops its location data. */
async function square(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = c.height = SIDE;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, SIDE, SIDE);
  g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, SIDE, SIDE);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.86));
  if (!blob) throw new Error("Could not read this photo.");
  return blob;
}

/** Your round with a small camera: a tap picks a photo. With a photo it first asks: another one, or none. */
export function PhotoPicker({ name, photo, size = 84, children }: { name: string; photo: string | null; size?: number; children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState(false);
  const [busy, start] = useTransition();
  const failed = () => showToast({ title: "The photo didn't save", line: "Please try another one" });

  const add = (file: File | undefined) => {
    if (!file) return;
    setSheet(false);
    start(async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase.auth.getClaims();
        const uid = data?.claims?.sub;
        if (typeof uid !== "string") return failed();
        const path = `${uid}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from("avatars").upload(path, await square(file), { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up.error) return failed();
        const saved = await setPhoto(path);
        if (!saved.ok) { await supabase.storage.from("avatars").remove([path]); failed(); }
      } catch { failed(); }
    });
  };
  const remove = () => {
    setSheet(false);
    start(async () => { if (!(await setPhoto(null).catch(() => ({ ok: false }))).ok) failed(); });
  };
  const pick = () => input.current?.click();
  return (
    <>
      <button type="button" disabled={busy} onClick={() => (photo ? setSheet(true) : pick())} aria-label={photo ? "Change your photo" : "Add a photo"}
        className={`flex shrink-0 items-center gap-4 rounded-full text-left ${busy ? "animate-pulse" : ""}`}>
        <span className="relative flex rounded-full ring-4 ring-card outline outline-1 outline-offset-4 outline-cl">
          <Round name={name} photo={photo} mine size={size} />
          <span aria-hidden className="absolute -bottom-1 -right-1.5 grid size-[32px] place-items-center rounded-full border-[3px] border-card bg-ink text-bg">
            <Camera size={15} weight="fill" />
          </span>
        </span>
        {children}
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ""; }} />
      {sheet && (
        <Sheet title="Your photo" sub="Everyone who opens your profile sees it" onClose={() => setSheet(false)}>
          <div className="grid gap-2.5">
            <button type="button" onClick={pick} className="btn w-full">Choose another</button>
            <button type="button" onClick={remove} className="min-h-12 rounded-button border border-edge bg-card font-semibold">Remove it</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
