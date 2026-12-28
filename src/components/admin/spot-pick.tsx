"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { ArrowsOutCardinal, MagnifyingGlass, MapPin, Minus, Plus, X } from "@phosphor-icons/react";
import { findPlaces } from "@/app/place-actions";
import { spotCities, spotCountry, type CityCheck } from "@/app/admin/spot-actions";
import type { Engine } from "@/components/map/engine";
import type { FoundPlace } from "@/lib/places";
import type { Option } from "@/lib/admin-types";
import { parsePlace } from "@/lib/facts";
import { Panel } from "@/components/panel";
import { inputClass, primary, secondary } from "@/components/admin/ui";

export type Spot = [lat: number, lng: number];
/** As far as our links between places and cities go (scripts/import/README.md). */
const CITY_KM = 22;
const ROUND = "inline-flex size-11 items-center justify-center bg-card text-ink";
const apart = (a: Spot, b: Spot) => {
  const r = Math.PI / 180, h = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
  return 12742e3 * Math.asin(Math.sqrt(h));
};
const distance = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10} m` : m < 9500 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`);
function Pin() {
  return (
    <svg width="38" height="50" viewBox="0 0 38 50" aria-hidden>
      <path d="M19 49C19 49 36 30 36 18A17 17 0 1 0 2 18C2 30 19 49 19 49Z" fill="var(--acc)" stroke="var(--card)" strokeWidth="2" /><circle cx="19" cy="18" r="6" fill="var(--card)" />
    </svg>
  );
}
const Credit = () => (
  <p className="absolute bottom-0 left-0 rounded-tr-lg bg-card/80 px-2 py-0.5 text-[10px] text-mut">
    <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>{" "}
    <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>{" "}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
  </p>
);

/** Starts a map in a box and keeps it for as long as the box is there. */
function useMap(at: Spot | null, moves: boolean, onMove: (e: Engine) => void) {
  const canvas = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null), move = useRef(onMove);
  const [state, setState] = useState<"wait" | "ready" | "failed">("wait");
  const key = JSON.stringify(at);
  useEffect(() => { move.current = onMove; });
  useEffect(() => {
    let off = false;
    const p = JSON.parse(key) as Spot | null;
    (async () => {
      const { createMap } = await import("@/components/map/engine");
      if (off || !canvas.current) return;
      const e = await createMap(canvas.current, {
        bounds: p ? [p[1] - 0.006, p[0] - 0.004, p[1] + 0.006, p[0] + 0.004] : [-20, 25, 45, 65], shapes: false, label: "The spot", twoFingers: !moves,
        onMove: () => { if (engine.current) move.current(engine.current); }, onView: () => {}, onHit: () => {}, onTiles: () => {},
      });
      if (off) { e.destroy(); return; }
      engine.current = e;
      await e.ready;
      if (!off) { setState("ready"); move.current(e); }
    })().catch((err) => { console.warn("Map:", err); if (!off) setState("failed"); });
    return () => { off = true; engine.current?.destroy(); engine.current = null; };
  }, [key, moves]);
  return { canvas, engine, state };
}

/** Asks whether a place that moved far away is still in its city. Without an answer nothing changes. */
function CityAsk({ spot, was, cities, setCities }: { spot: Spot; /** The cities it is in, before saving. */ was: string[]; cities: string[]; setCities: (c: string[]) => void }) {
  const [got, setGot] = useState<{ key: string; check: CityCheck | null } | null>(null);
  const key = JSON.stringify([spot, was]);
  useEffect(() => {
    let live = true;
    const [[lat, lng], ids] = JSON.parse(key) as [Spot, string[]];
    spotCities(lat, lng, ids).then((check) => { if (live) setGot({ key, check }); }, () => {});
    return () => { live = false; };
  }, [key]);
  const check = got?.key === key ? got.check : null;
  const far = check?.cities.map((c) => ({ ...c, m: apart(spot, [c.lat, c.lng]) })).filter((c) => c.m > CITY_KM * 1000) ?? [];
  if (!check || !far.length) return null;
  const rest = was.filter((c) => !far.some((f) => f.id === c)), names = far.map((c) => c.name).join(", ");
  const near = check.near && !was.includes(check.near.id) ? check.near : null;
  const answers = [{ text: `Still ${names}`, to: was }, ...(near ? [{ text: near.name, to: [...rest, near.id] }] : []), { text: near || !rest.length ? "No city" : `Not ${names}`, to: rest }];
  const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();
  return (
    <div role="group" aria-label="Which city is it in?" className="mt-2 rounded-tabs bg-[var(--cycling-tint)] p-3">
      <p className="mb-2 font-medium text-[var(--cycling-deep)]">{names} is {distance(far[0].m)} away. Which city is it in?</p>
      <div className="flex flex-wrap gap-2">
        {answers.map((a) => <button key={a.text} type="button" aria-pressed={same(a.to, cities)} onClick={() => setCities(a.to)}
          className={`min-h-11 rounded-tabs border px-3.5 font-medium ${same(a.to, cities) ? "ticked" : "border-cl bg-card"}`}>{a.text}</button>)}
      </div>
    </div>
  );
}

/** The spot of a thing in the form: a small map that shows it, and a large one to move it. */
export function SpotField({ name, value, was, countries, inCountries, change, setCountries, ask, wasCities = [], cities = [], setCities }: {
  name: string; /** The address somebody gave, ready to look for. */ ask?: string; value: Spot | null; /** Where it is now, before saving. */ was: Spot | null; countries: Option[]; inCountries: string[];
  /** Null: no spot. */ change: (s: Spot | null) => void; setCountries: (c: string[]) => void;
  /** The cities it is in before saving, and as they will be. */ wasCities?: string[]; cities?: string[]; setCities?: (c: string[]) => void;
}) {
  const box = useRef<HTMLDialogElement>(null), [open, setOpen] = useState(false), [numbers, setNumbers] = useState(false), [wrong, setWrong] = useState(false);
  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-mut">On the map</span>
      <div className="relative h-[210px] overflow-hidden rounded-map bg-[var(--sea)]">
        {value ? <Small key={value.join()} at={value} /> : <p className="absolute inset-0 grid place-items-center pb-10 text-mut">No spot yet</p>}
        <button type="button" onClick={() => setOpen(true)} className={`${secondary} absolute right-2.5 top-2.5 shadow-sm`}>
          <ArrowsOutCardinal size={18} aria-hidden />{value ? "Move it" : "Put it on the map"}</button>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-mut">
        {value && was && apart(value, was) > 5 && <span className="font-medium text-tk">{distance(apart(value, was))} from where it was</span>}
        <button type="button" aria-expanded={numbers} onClick={() => setNumbers(!numbers)} className="min-h-8 underline">Type the numbers</button>
      </p>
      {numbers && <input key={value?.join()} aria-label="Latitude, longitude" aria-invalid={wrong} defaultValue={value ? value.map((n) => n.toFixed(5)).join(", ") : ""} className={inputClass}
        onBlur={(e) => {
          const p = parsePlace(e.target.value);
          setWrong(p === undefined);
          if (e.target.value !== e.target.defaultValue && p !== undefined) change(p as Spot | null);
        }} />}
      {numbers && wrong && <p className="mt-1.5 text-sm text-[var(--motor-deep)]">Two numbers, like 45.055, 6.03</p>}
      {setCities && value && was && apart(value, was) > 5 && <CityAsk spot={value} was={wasCities} cities={cities} setCities={setCities} />}
      {/* Outside the form it belongs to: it has a search of its own. */}
      {open && createPortal(<Panel shown ref={box} onClose={() => setOpen(false)} aria-label={`Where ${name} is`} className="spot-panel desk:w-[860px]! desk:max-w-[92vw]!">
        <Mover name={name} ask={ask} at={value} was={was} countries={countries} inCountries={inCountries} close={() => box.current?.close()}
          use={(s, c) => { change(s); if (c) setCountries(c); box.current?.close(); }} />
      </Panel>, document.body)}
    </div>
  );
}

function Small({ at }: { at: Spot }) {
  const { canvas, state } = useMap(at, false, () => {});
  return (
    <div className="pointer-events-none absolute inset-0"><div ref={canvas} className="h-full w-full" />
      {state === "failed" && <p className="absolute inset-0 grid place-items-center text-sm text-mut">The map didn&rsquo;t load.</p>}
      {state === "ready" && <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full"><Pin /></span>}<Credit /></div>
  );
}

/** The map moves and the pin stays in the middle, so a finger never covers the spot. */
function Mover({ name, ask, at, was, countries, inCountries, use, close }: { name: string; ask?: string; at: Spot | null; was: Spot | null; countries: Option[]; inCountries: string[]; use: (s: Spot, countries: string[] | null) => void; close: () => void }) {
  const old = useRef<HTMLSpanElement>(null), [spot, setSpot] = useState<Spot | null>(at);
  const [q, setQ] = useState(ask ?? ""), [found, setFound] = useState<FoundPlace[] | null>(null), [error, setError] = useState<string | null>(null), [pending, start] = useTransition();
  const [code, setCode] = useState<string | null>(null);
  const { canvas, engine, state } = useMap(at, true, (e) => {
    const c = e.center();
    setSpot([c.lat, c.lng]);
    if (was && old.current) { const p = e.project(was[1], was[0]); old.current.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`; }
  });
  // Which country it is in now, a moment after the map stands still.
  useEffect(() => {
    if (!spot) return;
    const t = setTimeout(() => { void spotCountry(spot[0], spot[1]).then(setCode, () => {}); }, 400);
    return () => clearTimeout(t);
  }, [spot]);
  const away = spot && was ? apart(spot, was) : 0;
  const abroad = !!code && inCountries.length > 0 && !inCountries.includes(code);
  const nameOf = (c: string) => countries.find((x) => x.key === c)?.name ?? c;
  return (
    <div className="flex h-[82dvh] flex-col desk:h-[640px]">
      <div className="grid gap-2 px-4 pb-3 pt-1 desk:pt-4">
        <div className="flex items-center justify-between gap-3"><h2 className="heading min-w-0 truncate">{name}</h2>
          <button type="button" aria-label="Close" onClick={close} className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={20} aria-hidden /></button></div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); start(async () => { const r = await findPlaces(q); if (r.ok) { setFound(r.data ?? []); setError(null); } else { setFound(null); setError(r.error); } }); }}>
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-edge bg-pill px-3 text-mut focus-within:border-acc"><MagnifyingGlass size={18} aria-hidden /><span className="sr-only">Find an address or a place</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Address or place" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut" /></label>
          <button type="submit" disabled={pending || q.trim().length < 2} className={secondary}>Find</button>
        </form>
        {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
        {found && (
          <ul className="max-h-[190px] overflow-y-auto rounded-card border border-cl bg-card">
            {found.map((f, i) => (
              <li key={i} className="border-b border-line last:border-b-0"><button type="button" onClick={() => { setFound(null); engine.current?.go(f.place.lng!, f.place.lat!, 15.4); }} className="flex min-h-12 w-full items-center gap-3 px-3 py-1.5 text-left">
                <MapPin size={18} aria-hidden className="shrink-0 text-mut" /><span className="min-w-0"><span className="block truncate font-medium">{f.name}</span><span className="block truncate text-sm text-mut">{f.line}</span></span></button></li>
            ))}
            {!found.length && <li className="px-4 py-3 text-mut">Nothing found with those words.</li>}
          </ul>
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sea)]">
        <div ref={canvas} className="h-full w-full" />
        {state === "failed" && <p role="alert" className="absolute inset-0 grid place-items-center text-mut">The map didn&rsquo;t load. Try again later.</p>}
        {state === "ready" && (
          <>
            {was && <span ref={old} aria-hidden className={`pointer-events-none absolute left-0 top-0 size-4 rounded-full border-2 border-card bg-[var(--ring)] ${away > 5 ? "" : "invisible"}`} />}
            <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full"><Pin /></span>
            <div className="absolute bottom-3 right-2.5 flex flex-col overflow-hidden rounded-tabs border border-cl shadow-sm">
              <button type="button" className={`${ROUND} border-b border-line`} onClick={() => engine.current?.zoom(1)} aria-label="Zoom in"><Plus size={20} aria-hidden /></button>
              <button type="button" className={ROUND} onClick={() => engine.current?.zoom(-1)} aria-label="Zoom out"><Minus size={20} aria-hidden /></button>
            </div>
          </>
        )}
        <Credit />
      </div>
      <div className="grid gap-2 px-4 pb-5 pt-3">
        <p className="text-[15px] text-mut">{abroad ? <span className="font-medium text-[var(--cycling-deep)]">Another country: {nameOf(code!)}, not {inCountries.map(nameOf).join(", ")}</span>
          : away > 5 ? `${distance(away)} from where it was` : was ? "Move the map until the pin is right" : "Find it, then move the map until the pin is right"}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!spot} onClick={() => use(spot!, abroad ? [code!] : null)} className={`${primary} flex-1`}>{abroad ? "Use this spot and country" : "Use this spot"}</button>
        </div>
      </div>
    </div>
  );
}
