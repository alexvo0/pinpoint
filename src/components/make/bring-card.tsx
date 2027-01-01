"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { CaretRight, ClipboardText } from "@phosphor-icons/react";

const BringIn = lazy(() => import("@/components/make/bring-in").then((m) => ({ default: m.BringIn })));

/** The way to a pasted list or a file, the same wherever it stands. */
export function BringCard({ onClick, className = "" }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={`flex min-h-[60px] w-full items-center gap-3 rounded-card border border-edge bg-card px-4 text-left ${className}`}>
      <ClipboardText size={22} className="shrink-0 text-acc" aria-hidden />
      <span className="min-w-0 flex-1 py-2 leading-snug"><span className="block font-medium">Bring in a lot at once</span><span className="block text-sm text-mut">Paste a list, or choose a file</span></span>
      <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
    </button>
  );
}

const SEEN = "paste-seen";
const seenOn = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(SEEN) || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
/** On a catalogue where somebody logged nothing yet: what they kept elsewhere comes straight in here. Only the first time they
    open it on this device (Alex, 1 Jan 2027); after that it is behind "Add a film". */
export function BringHere({ id, kind }: { id: string; kind: string }) {
  const [shown, setShown] = useState(false), [open, setOpen] = useState(false);
  // Coming back to the page is a second time as well. What was open for less than a second nobody saw.
  useEffect(() => {
    const first = !seenOn().includes(id), frame = requestAnimationFrame(() => setShown(first));
    const timer = first ? setTimeout(() => { try { localStorage.setItem(SEEN, JSON.stringify([...new Set([...seenOn(), id])])); } catch { /* then it shows again */ } }, 1000) : undefined;
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [id]);
  return <>
    {shown && <div data-once><BringCard onClick={() => setOpen(true)} className="mb-3 mt-3" /></div>}
    {open && <Suspense><BringIn goes={{ here: { id, kind }, onDone: () => setOpen(false) }} onClose={() => setOpen(false)} /></Suspense>}
  </>;
}
