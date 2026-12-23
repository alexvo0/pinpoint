"use client";

import { useEffect, useRef, useState } from "react";
import { DownloadSimple, Export, LinkSimple } from "@phosphor-icons/react";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";

const copy = async (path: string) => {
  const url = new URL(path, window.location.origin).toString();
  try { await navigator.clipboard.writeText(url); showToast({ title: "Link copied", line: "Anyone can open it, without an account" }); }
  catch { showToast({ title: "Copy this link", line: url }); }
};

/** Your profile as a picture (counts and pins) or as a link. */
export function ShareProfile({ path, title }: { path: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Share your profile"
        className="inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card hover:bg-bg"><Export size={22} /></button>
      {open && <Sheet title="Share your profile" onClose={() => setOpen(false)}><Share path={path} title={title} /></Sheet>}
    </>
  );
}

function Share({ path, title }: { path: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const file = useRef<File | null>(null);
  // Fetched when the sheet opens: phones only share a file straight after the tap, so it has to be here by then.
  useEffect(() => {
    const stop = new AbortController();
    let made: string | null = null;
    fetch(`${path}/picture`, { signal: stop.signal, cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error(); return r.blob(); })
      .then((b) => {
        file.current = new File([b], "profile.png", { type: "image/png" });
        made = URL.createObjectURL(b);
        setUrl(made);
      })
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => { stop.abort(); if (made) URL.revokeObjectURL(made); };
  }, [path]);
  const share = async () => {
    const f = file.current;
    if (!f || !url) return;
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f], title }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
  };
  return (
    <>
      <div className="mx-auto grid aspect-[4/5] max-h-[46dvh] max-w-full place-items-center overflow-hidden rounded-map border border-cl bg-card">
        {url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url} alt={`${title}: your counts and pinned lists`} className="size-full object-contain" />
          : failed ? <p className="px-6 text-center text-sm text-mut">The picture didn&rsquo;t load. The link still works.</p>
          : <span className="size-full animate-pulse bg-segb" role="status" aria-label="Making the picture" />}
      </div>
      <div className="mt-4 grid gap-2.5">
        <button type="button" onClick={share} disabled={!url} className="btn inline-flex w-full items-center justify-center gap-2 disabled:opacity-50">
          <DownloadSimple size={20} weight="bold" aria-hidden />Share or save the picture
        </button>
        <button type="button" onClick={() => copy(path)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-button border border-cl bg-card font-semibold">
          <LinkSimple size={20} weight="bold" aria-hidden />Copy the link
        </button>
      </div>
    </>
  );
}

/** Only the link, for asking friends to add you. */
export function CopyProfileLink({ path }: { path: string }) {
  return (
    <button type="button" onClick={() => copy(path)} className="btn inline-flex items-center justify-center gap-2 px-6">
      <LinkSimple size={20} weight="bold" aria-hidden />Copy your link
    </button>
  );
}
