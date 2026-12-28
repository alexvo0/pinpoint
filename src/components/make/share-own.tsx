"use client";

import { useEffect, useState } from "react";
import { Copy, Export, ImageSquare } from "@phosphor-icons/react";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { copyLink, sharePath } from "@/lib/share";

const KINDS = [["cover", "The cover with a question"], ["boxes", "The names with boxes"]] as const;

/** Sharing a list you made: a picture for your story, or its link (Alex, 27 Dec 2026: both pictures). */
export function ShareOwn({ listId, name, path, onClose }: { listId: string; name: string; path: string; onClose: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("cover"), [files, setFiles] = useState<Record<string, { file: File; url: string }>>({});
  // Read before the tap: a phone opens its share menu only right after one.
  useEffect(() => {
    let live = true;
    for (const [k] of KINDS) void fetch(`/make/${listId}/story?kind=${k}`).then((r) => (r.ok ? r.blob() : null), () => null).then((blob) => {
      if (live && blob) setFiles((f) => ({ ...f, [k]: { file: new File([blob], `${path.split("/").pop()}-${k}.jpg`, { type: "image/jpeg" }), url: URL.createObjectURL(blob) } }));
    });
    return () => { live = false; };
  }, [listId, path]);
  const send = async () => {
    const file = files[kind]?.file;
    if (!file) return;
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = files[kind].url; a.download = file.name; a.click();
    showToast({ title: "Picture saved" });
  };
  const line = "flex min-h-14 w-full items-center gap-3 border-b border-line px-4 text-left font-medium last:border-b-0 hover:bg-bg focus-visible:-outline-offset-2";
  return (
    <Sheet title="Share your list" onClose={onClose}>
      <div role="radiogroup" aria-label="Picture for your story" className="flex gap-3 pt-1">
        {KINDS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} aria-label={label} onClick={() => setKind(k)}
            className={`aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-tabs ${files[k] ? "" : "animate-pulse"} bg-segb ${kind === k ? "outline-3 outline-offset-2 outline-acc" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {files[k] && <img src={files[k].url} alt="" className="size-full object-cover" />}
          </button>
        ))}
        <p className="flex min-w-0 flex-1 flex-col justify-center gap-2 text-sm text-mut"><ImageSquare size={24} aria-hidden />Picture for your story</p>
      </div>
      <button type="button" disabled={!files[kind]} onClick={() => void send()} className="btn mt-4 w-full disabled:opacity-50">Share the picture</button>
      <div className="mt-3 overflow-hidden rounded-card border border-edge bg-card">
        <button type="button" onClick={() => void sharePath(path, name)} className={line}><Export size={20} className="text-mut" aria-hidden />Send the link</button>
        <button type="button" onClick={() => void copyLink(path)} className={line}><Copy size={20} className="text-mut" aria-hidden />Copy the link</button>
      </div>
    </Sheet>
  );
}
