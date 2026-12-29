"use client";

import { useEffect, useRef, useState } from "react";
import type { Engine } from "@/components/map/engine";

type Spot = { lat: number; lng: number };
/** The map moves and the pin stays in the middle, so a finger never covers the spot. `at` starts it, and a new one moves it there. */
export function PinMap({ at, wide, height, onSpot, children }: { at: Spot | null; /** Only the city is known: start further out. */ wide?: boolean; height: number; /** A moment after it stands still. */ onSpot: (s: Spot) => void; children?: React.ReactNode }) {
  const canvas = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null), tell = useRef(onSpot), first = useRef({ at, wide }), rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [state, setState] = useState<"wait" | "ready" | "failed">("wait");
  useEffect(() => { tell.current = onSpot; });
  useEffect(() => {
    let off = false;
    (async () => {
      const { createMap } = await import("@/components/map/engine");
      if (off || !canvas.current) return;
      const { at: p, wide: far } = first.current, d = far ? 0.03 : 0.0022;
      const e = await createMap(canvas.current, {
        bounds: p ? [p.lng - d * 1.5, p.lat - d, p.lng + d * 1.5, p.lat + d] : [-20, 25, 45, 65], shapes: false, label: "Move the map until the pin is right", twoFingers: false,
        onMove: () => {
          clearTimeout(rest.current);
          rest.current = setTimeout(() => { const c = engine.current?.center(); if (c && !off) tell.current(c); }, 600);
        }, onView: () => {}, onHit: () => {}, onTiles: () => {},
      });
      if (off) { e.destroy(); return; }
      engine.current = e;
      await e.ready;
      if (!off) setState("ready");
    })().catch((err) => { console.warn("Map:", err); if (!off) setState("failed"); });
    return () => { off = true; clearTimeout(rest.current); engine.current?.destroy(); engine.current = null; };
  }, []);
  useEffect(() => { if (at && at !== first.current.at) engine.current?.go(at.lng, at.lat, 16.5); }, [at]);
  return (
    <div className="relative overflow-hidden rounded-card bg-[var(--sea)]" style={{ height }}>
      <div ref={canvas} className="size-full" />
      {state === "failed" && <p role="alert" className="absolute inset-0 grid place-items-center text-sm text-mut">The map didn&rsquo;t load.</p>}
      {state === "ready" && (
        <svg width="38" height="50" viewBox="0 0 38 50" aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
          <path d="M19 49C19 49 36 30 36 18A17 17 0 1 0 2 18C2 30 19 49 19 49Z" fill="var(--acc)" stroke="var(--card)" strokeWidth="2" /><circle cx="19" cy="18" r="6" fill="var(--card)" />
        </svg>
      )}
      {children}
      <p className="absolute bottom-0 left-0 rounded-tr-lg bg-card/80 px-2 py-0.5 text-[10px] text-mut">
        <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>{" "}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      </p>
    </div>
  );
}
