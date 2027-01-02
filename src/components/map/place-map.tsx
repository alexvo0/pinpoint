"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowsOut, Minus, Plus, X } from "@phosphor-icons/react";
import type { Engine } from "@/components/map/engine";

const BUTTON = "inline-flex size-11 items-center justify-center bg-card text-ink";

/**
 * Where one thing is. `children` is a still drawing with a dot; a tap opens the map you can move, over the whole screen
 * and close by. The real map loads only then, so the page of a thing stays light.
 */
export function PlaceMap({ at, name, done, children }: { at: [lng: number, lat: number]; name: string; done: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Look around ${name} on the map`}
        className="relative block h-[190px] w-full overflow-hidden rounded-map border border-edge bg-[var(--sea)] desk:aspect-[1.6] desk:h-auto">
        {children}
        <span aria-hidden className="absolute bottom-2.5 right-2.5 inline-flex size-11 items-center justify-center rounded-tabs border border-cl bg-card shadow-sm"><ArrowsOut size={20} /></span>
      </button>
      {open && <Large at={at} name={name} done={done} onClose={() => setOpen(false)} />}
    </>
  );
}

function Large({ at: [lng, lat], name, done, onClose }: { at: [number, number]; name: string; done: boolean; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [state, setState] = useState<"wait" | "ready" | "failed">("wait");
  const [tiles, setTiles] = useState(false);

  useEffect(() => {
    let off = false;
    box.current?.showModal();
    (async () => {
      const { createMap } = await import("@/components/map/engine");
      if (off || !canvas.current) return;
      const e = await createMap(canvas.current, {
        bounds: [lng - 0.05, lat - 0.05, lng + 0.05, lat + 0.05], shapes: false, label: name, twoFingers: false,
        onMove: () => {}, onView: () => {}, onHit: () => {}, onTiles: () => setTiles(true),
      });
      if (off) { e.destroy(); return; }
      engine.current = e;
      await e.ready;
      if (off) return;
      e.setPoints([[lng, lat, done ? 1 : 0, 1, null, null]], true);
      setState("ready");
    })().catch((err) => { console.warn("Map:", err); if (!off) setState("failed"); });
    return () => { off = true; engine.current?.destroy(); engine.current = null; };
  }, [lng, lat, name, done]);

  return (
    <dialog ref={box} aria-label={`Map around ${name}`} onClose={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-[var(--sea)] p-0 text-ink">
      <div ref={canvas} className="h-full w-full" />
      {state === "wait" && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-mut">The map is loading</p>}
      {state === "failed" && <p role="alert" className="absolute inset-0 grid place-items-center text-sm text-mut">The map didn&rsquo;t load. Try again later.</p>}
      <div className="absolute inset-x-2.5 top-[max(10px,env(safe-area-inset-top))] flex items-start justify-between gap-3">
        <p className="rounded-tabs border border-cl bg-card px-3.5 py-2.5 font-medium shadow-sm">{name}</p>
        <button type="button" onClick={() => box.current?.close()} aria-label="Close the map" className={`${BUTTON} shrink-0 rounded-tabs border border-cl shadow-sm`}><X size={20} aria-hidden /></button>
      </div>
      {state === "ready" && (
        <div className="absolute bottom-[max(28px,env(safe-area-inset-bottom))] right-2.5 flex flex-col overflow-hidden rounded-tabs border border-cl shadow-sm">
          <button type="button" className={`${BUTTON} border-b border-line`} onClick={() => engine.current?.zoom(1)} aria-label="Zoom in"><Plus size={20} aria-hidden /></button>
          <button type="button" className={BUTTON} onClick={() => engine.current?.zoom(-1)} aria-label="Zoom out"><Minus size={20} aria-hidden /></button>
        </div>
      )}
      {tiles && (
        <p className="absolute bottom-0 left-0 rounded-tr-lg bg-card/80 px-2 py-0.5 text-[10px] text-mut">
          <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>{" "}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
        </p>
      )}
    </dialog>
  );
}
