"use client";

import { useEffect, useRef, useState } from "react";
import type { Engine } from "@/components/map/engine";
import type { DoubleThing } from "@/lib/doubles";

const COLOURS = ["var(--acc)", "var(--cycling-deep)", "var(--nature-deep)", "var(--motor-deep)"];
/** The number of a copy, the same beside its name and on the map. */
export function Pin({ n, off }: { n: number; off?: boolean }) {
  return (
    <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${off ? "opacity-50" : ""}`}
      style={{ background: COLOURS[(n - 1) % COLOURS.length], color: "var(--card)" }}>{n}</span>
  );
}

/** Where the copies are, each with its number. The map loads only for a row that is open. */
export function CaseMap({ things, className }: { things: Pick<DoubleThing, "lat" | "lng">[]; className: string }) {
  const canvas = useRef<HTMLDivElement>(null), pins = useRef<(HTMLSpanElement | null)[]>([]);
  const [failed, setFailed] = useState(false), [ready, setReady] = useState(false);
  const spots = things.flatMap((t, i) => (t.lat !== null && t.lng !== null ? [{ n: i + 1, lat: t.lat, lng: t.lng }] : []));
  const key = JSON.stringify(spots);

  useEffect(() => {
    let off = false, engine: Engine | null = null;
    const at = JSON.parse(key) as { lat: number; lng: number }[];
    const lats = at.map((s) => s.lat), lngs = at.map((s) => s.lng);
    // Never closer than about a kilometre, so there is something around it to go by.
    const dy = Math.max(0.006, (Math.max(...lats) - Math.min(...lats)) * 0.3), dx = Math.max(0.01, (Math.max(...lngs) - Math.min(...lngs)) * 0.3);
    const place = () => at.forEach((s, i) => {
      const p = engine?.project(s.lng, s.lat), el = pins.current[i];
      if (p && el) el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
    });
    (async () => {
      const { createMap } = await import("@/components/map/engine");
      if (off || !canvas.current) return;
      const e = await createMap(canvas.current, {
        bounds: [Math.min(...lngs) - dx, Math.min(...lats) - dy, Math.max(...lngs) + dx, Math.max(...lats) + dy], shapes: false, label: "Where they are",
        twoFingers: matchMedia("(pointer: coarse)").matches, onMove: place, onView: () => {}, onHit: () => {}, onTiles: () => {},
      });
      if (off) { e.destroy(); return; }
      engine = e;
      await e.ready;
      if (off) return;
      place();
      setReady(true);
    })().catch((err) => { console.warn("Map:", err); if (!off) setFailed(true); });
    return () => { off = true; engine?.destroy(); };
  }, [key]);

  if (!spots.length) return null;
  return (
    <div className={`relative overflow-hidden rounded-map border border-cl bg-[var(--sea)] ${className}`}>
      <div ref={canvas} className="h-full w-full" />
      {failed && <p className="absolute inset-0 grid place-items-center text-sm text-mut">The map didn&rsquo;t load.</p>}
      {spots.map((s, i) => (
        <span key={s.n} ref={(el) => { pins.current[i] = el; }} aria-hidden className={`pointer-events-none absolute left-0 top-0 rounded-full border-2 border-card ${ready ? "" : "invisible"}`}><Pin n={s.n} /></span>
      ))}
      <p className="absolute bottom-0 right-0 rounded-tl-lg bg-card/80 px-2 py-0.5 text-[10px] text-mut">
        <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>{" "}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      </p>
    </div>
  );
}
