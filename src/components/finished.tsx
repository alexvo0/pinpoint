"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Export } from "@phosphor-icons/react";
import { closeBadge, pinBadge } from "@/app/profile-actions";
import { Panel } from "@/components/panel";
import { Badge } from "@/components/profile/pins";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { hueVars, listLook, type ListLook } from "@/lib/categories";
import { yearsText, type Finished } from "@/lib/finished";
import { followedName, listHref } from "@/lib/list-parts";
import { sharePath } from "@/lib/share";
import { settleFinished } from "@/lib/waiting";

const partOf = (f: Finished) => (f.part && f.partId ? { ...f.part, id: f.partId } : null);
export const finishedHref = (f: Finished) => listHref(f.slug, partOf(f));
export const finishedName = (f: Finished) => followedName(f.name, f.part ? [f.part] : null);

const at = (a: number, r: number) => `${(50 + r * Math.sin(a)).toFixed(2)} ${(50 - r * Math.cos(a)).toFixed(2)}`;
/** The badge, large: its pieces close once, unless somebody asked their device for less movement. */
export function ClosingBadge({ categoryKey, look, year, pieces }: { categoryKey: string | null; look: ListLook; year?: number | null; pieces: number }) {
  const n = Math.min(12, Math.max(4, pieces)), mid = hueVars(listLook(categoryKey, look).hue).mid;
  return (
    <span className="relative grid size-[150px] place-items-center">
      <svg aria-hidden viewBox="5 5 90 90" className="finish-pieces absolute inset-0 overflow-visible">
        <defs><clipPath id="finish"><rect x="17" y="17" width="66" height="66" rx="21" transform="rotate(45 50 50)" /></clipPath></defs>
        {Array.from({ length: n }, (_, i) => {
          const a = (i / n) * 2 * Math.PI, b = ((i + 1) / n) * 2 * Math.PI, m = (a + b) / 2;
          return <g key={i} style={{ "--x": `${(16 * Math.sin(m)).toFixed(1)}px`, "--y": `${(-16 * Math.cos(m)).toFixed(1)}px` } as CSSProperties}>
            <path clipPath="url(#finish)" d={`M50 50L${[0, 1, 2, 3, 4].map((k) => at(a + ((b - a) * k) / 4, 90)).join("L")}Z`} style={{ fill: mid }} /></g>;
        })}
      </svg>
      <span className="finish-whole relative flex"><Badge categoryKey={categoryKey} look={look} size={138} year={year} /></span>
    </span>
  );
}

/** What a finished list looks like as a pop-up: signed in with Pin and Share, without an account with the button that saves it. */
export function FinishedPanel({ name, line, badge, onClose, children }: { name: string; line: string; badge: { categoryKey: string | null; look: ListLook; year?: number | null; pieces: number }; onClose: () => void; children: ReactNode }) {
  return (
    <Panel shown aria-label={`Finished: ${name}`} onClose={onClose}>
      <div className="flex flex-col items-center px-5 pb-5 pt-5 text-center">
        <ClosingBadge {...badge} />
        <p className="mt-4 text-mut">Finished</p>
        <h2 className="mt-1 font-display text-[27px] font-bold leading-[1.08] tracking-[-0.03em] text-balance [overflow-wrap:anywhere]">{name}</h2>
        <p className="mt-1.5 text-mut">{line}</p>
        <div className="mt-6 grid w-full gap-2">{children}</div>
      </div>
    </Panel>
  );
}

const SECOND = "flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-segb px-5 font-semibold disabled:opacity-50";

/** Once, on the last tick of a list (Alex, 30 Dec 2026). Closed without pinning, the profile doesn't ask again. */
export function FinishedNow({ finished: f, onClose }: { finished: Finished; onClose: () => void }) {
  const name = finishedName(f), { share, ready } = useBadgePicture(f.slug, partOf(f)), [pinned, setPinned] = useState(false);
  const pin = async (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.closest("dialog");
    setPinned(true);
    const r = await pinBadge(f.id).catch(() => ({ ok: false }));
    if (!r.ok) { setPinned(false); return showToast({ title: "That didn\u2019t work", line: "A profile has room for eight pins" }); }
    box?.close();
    showToast({ title: "On your profile" });
  };
  return (
    <FinishedPanel name={name} line={[`All ${f.total.toLocaleString("en")}`, yearsText(f)].filter(Boolean).join(" \u00b7 ")} badge={{ categoryKey: f.category, look: f, year: f.year, pieces: f.total }}
      onClose={() => { if (f.pin && !pinned) void closeBadge(f.id).catch(() => {}); onClose(); }}>
      {f.pin && <button type="button" disabled={pinned} onClick={pin} className="btn w-full rounded-full!">Pin to profile</button>}
      <button type="button" disabled={!ready} onClick={() => void share()} className={SECOND}><Export size={19} aria-hidden />Share</button>
    </FinishedPanel>
  );
}

/** The picture of a badge, read before the tap: a phone opens its share menu only right after one. */
function useBadgePicture(slug: string, part: { id: string; fact?: string | null } | null) {
  const src = `/l/${slug}/badge${part ? `?${part.fact ? `fact=${encodeURIComponent(part.fact)}` : `part=${part.id}`}` : ""}`;
  const [got, setGot] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    let live = true, url = "";
    void fetch(src).then((r) => (r.ok ? r.blob() : null), () => null).then((blob) => {
      if (live && blob) setGot({ file: new File([blob], `${slug}.jpg`, { type: "image/jpeg" }), url: (url = URL.createObjectURL(blob)) });
    });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [src, slug]);
  const share = async () => {
    if (!got) return;
    if (navigator.canShare?.({ files: [got.file] })) {
      try { await navigator.share({ files: [got.file] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = got.url; a.download = got.file.name; a.click();
    showToast({ title: "Picture saved" });
  };
  return { share, ready: !!got, url: got?.url ?? null };
}

/** On the card of a finished list. `path`: its link, for a list others can open. */
export function ShareBadge(props: { slug: string; part: { id: string; fact?: string | null } | null; name: string; path: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Share your badge" onClick={() => setOpen(true)} className="relative grid size-11 shrink-0 place-items-center rounded-full text-white"><Export size={22} /></button>
      {open && <BadgeSheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
function BadgeSheet({ slug, part, name, path, onClose }: Parameters<typeof ShareBadge>[0] & { onClose: () => void }) {
  const { share, ready, url } = useBadgePicture(slug, part);
  return (
    <Sheet title="Share your badge" onClose={onClose}>
      <div className={`mx-auto aspect-[9/16] w-[190px] overflow-hidden rounded-card bg-segb ${url ? "" : "animate-pulse"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt={`The badge of ${name}`} className="size-full object-cover" />}
      </div>
      <button type="button" disabled={!ready} onClick={() => void share()} className="btn mt-4 w-full rounded-full! disabled:opacity-50">Share the picture</button>
      {path && <button type="button" onClick={() => void sharePath(path, name)} className={`${SECOND} mt-2`}>Send the link</button>}
    </Sheet>
  );
}

const asked = new Set<string>();
/** A list that turns out to be finished while nobody said so yet: after a file, the first minutes, or following one that was full already. Once per visit. */
export function SettleFinished({ ids }: { ids: string[] }) {
  const key = ids.filter((id) => !asked.has(id)).join();
  useEffect(() => {
    if (!key) return;
    // A tick that was made just now asks for itself, so this waits for that.
    const t = setTimeout(() => { for (const id of key.split(",")) asked.add(id); settleFinished(); }, 2500);
    return () => clearTimeout(t);
  }, [key]);
  return null;
}
