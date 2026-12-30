"use client";

import { useRef, useState, type ReactNode } from "react";
import { CaretLeft, CaretRight, Crosshair, MapPin, PencilSimple, Plus } from "@phosphor-icons/react";
import { setSaw, setTick } from "@/app/actions";
import { addMissing, addressAt, closeBy, findMissing } from "@/app/missing-actions";
import { findPlaces } from "@/app/place-actions";
import { inputClass } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import type { RowList } from "@/components/list-row";
import { PinMap } from "@/components/map/pin-map";
import type { LogInput } from "@/lib/log-input";
import { chainOf, noStreet, type Close, type How, type Missing } from "@/lib/missing-words";
import type { Place } from "@/lib/own-lists";
import { distanceIn, sportOf } from "@/lib/runs";
import { keepAndSend, newKey, tickNow } from "@/lib/waiting";

const OFFLINE = "That didn\u2019t work. Check your connection and try again.";
const row = "flex min-h-14 w-full items-center gap-3 px-4 text-left disabled:opacity-60", card = "overflow-hidden rounded-card border border-edge bg-card";
export const LinkRow = ({ icon, onClick, disabled, children }: { icon: ReactNode; onClick: () => void; disabled?: boolean; children: ReactNode }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="flex min-h-11 items-center gap-2 px-1 font-medium text-acc disabled:opacity-60">{icon}{children}</button>
);

/** Adds a missing place to a list and ticks it, the way that list ticks. */
export function useAdd(list: RowList, onAdded: (id: string, name: string) => void) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [gone, setGone] = useState<string[]>([]), keys = useRef<Record<string, string>>({});
  const tick = async (id: string, name: string) => {
    const log: LogInput | null = list.saw && !list.way ? { entityId: id, status: "logged", fields: { saw: [list.saw] } } : null, way = list.way ?? null;
    const sent = tickNow({ entity: id, name, log, way });
    if (sent) return (await sent) !== "refused";
    const path = window.location.pathname;
    const r = await keepAndSend({ entity: id, name, log, way }, (key) => (log ? setSaw(log, path, key) : setTick(id, true, path, key, way)));
    return r === "waiting" || !!r?.ok;
  };
  const run = async (of: string, f: () => Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }>) => {
    if (busy) return;
    setBusy(of); setError(null);
    const r = await f().catch(() => null), done = r?.ok ? await tick(r.id, r.name).catch(() => false) : false;
    setBusy(null);
    if (r?.ok && done) { setGone((g) => [...g, of]); onAdded(r.id, r.name); } else setError(r && !r.ok ? r.error : OFFLINE);
  };
  return {
    busy, error,
    /** What was added just now: no longer offered. */
    gone,
    /** One key per place, so a second try after a lost answer adds it once. */
    add: (of: string, how: How, place: Place | null, name: string | null, distance?: string | null, qid?: string) => run(of, () => addMissing((keys.current[of] ??= newKey()), list.id, how, place, name, distance, qid)),
    /** We have it after all. */
    have: (id: string, name: string) => run(id, async () => ({ ok: true, id, name })),
  };
}
type Adding = ReturnType<typeof useAdd>;

/** Places that are not on the list yet, each one tap to add. */
export function MissingRows({ rows, list, adding }: { rows: Missing[]; list: RowList; adding: Adding }) {
  return (
    <ul className={card}>
      {rows.map((m) => (
        <li key={m.key} className="border-b border-line last:border-b-0">
          <button type="button" disabled={!!adding.busy} onClick={() => void (m.have ? adding.have(m.have.id, m.have.name) : adding.add(m.key, m.how, m.place, m.name, null, m.place ? undefined : m.key))} aria-label={`Add ${m.have?.name ?? m.name}`}
            className={`${row} ${adding.busy === m.key || adding.busy === m.have?.id ? "animate-pulse" : ""}`}>
            {m.place && <CategoryTile categoryKey={list.categoryKey ?? "other"} size={32} />}
            <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{m.have?.name ?? m.name}</span>{m.line && <span className="block truncate text-sm text-mut">{m.line}</span>}</span>
            <span aria-hidden className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-full bg-tint text-tk"><Plus size={16} weight="bold" /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The map, asked once per tap. */
export function useMapSearch(list: string) {
  const [state, setState] = useState<{ q: string; busy: boolean; rows: Missing[] | null; error: string | null } | null>(null);
  const look = async (q: string) => {
    setState({ q, busy: true, rows: null, error: null });
    const r = await findMissing(list, q).catch(() => ({ ok: false as const, error: OFFLINE }));
    setState({ q, busy: false, rows: r.ok ? r.data : null, error: r.ok ? null : r.error });
  };
  return { state, look };
}

const Way = ({ icon, text, disabled, onClick }: { icon: ReactNode; text: string; disabled: boolean; onClick: () => void }) => (
  <li className="border-b border-line last:border-b-0"><button type="button" disabled={disabled} onClick={onClick} className={`${row} text-tk`}>{icon}<span className="flex-1 font-medium text-ink">{text}</span><CaretRight size={14} className="text-mut" aria-hidden /></button></li>
);

type Step = { at: "how" } | { at: "address" } | { at: "pin"; how: How; spot: { lat: number; lng: number } | null; wide?: boolean } | { at: "close"; how: How; place: Place; near: Close[] };

/** Adding it yourself: you stand there, you point to it, or you know the address (Alex, 28 Dec 2026). */
export function AddYourself({ list, word, typed, around, onAdded, onBack }: {
  list: RowList; /** "a McDonald's". */ word: string; /** What was typed in the search. */ typed: string; /** The city to open the map on. */ around: { lat: number; lng: number } | null; onAdded: (id: string, name: string) => void; onBack: () => void;
}) {
  const chain = chainOf(list.categoryKey), one = word.replace(/^an? /, "");
  const [step, setStep] = useState<Step>({ at: "how" }), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(chain ? "" : typed), [street, setStreet] = useState(chain ? typed : ""), [city, setCity] = useState("");
  /** Of a run or triathlon: what the name says, until they choose. */
  const [far, setFar] = useState<string | null>(null);
  const distances = list.sport ? sportOf(list.sport).distances : null, distance = distances ? far ?? distanceIn(list.sport!, name) : null;
  /** Typed by hand, or found by its address: moving the map doesn't change it then. */
  const [mine, setMine] = useState(false);
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null), [here, setHere] = useState<{ city: string | null; country: string | null; land: string | null } | null>(null), asked = useRef(0);
  const adding = useAdd(list, onAdded);

  const atSpot = (s: { lat: number; lng: number }) => {
    setSpot(s);
    const n = ++asked.current;
    void addressAt(s.lat, s.lng).then((a) => {
      if (n !== asked.current || !a) return;
      setHere(a);
      if (!mine) setStreet(a.street ?? "");
    }, () => {});
  };
  const open = (s: Extract<Step, { at: "pin" }>, keep = false) => {
    setError(null); setMine(keep); setHere(null); setSpot(null);
    if (!keep) setStreet("");
    setStep(s);
    if (s.spot) { if (keep) { setSpot(s.spot); void addressAt(s.spot.lat, s.spot.lng).then((a) => { if (a) setHere(a); }, () => {}); } else atSpot(s.spot); }
  };
  const locate = (then: (s: { lat: number; lng: number }) => void) => {
    if (!("geolocation" in navigator)) return setError("This device doesn\u2019t say where it is. Point to it on the map instead.");
    setBusy(true); setError(null);
    navigator.geolocation.getCurrentPosition(({ coords }) => { setBusy(false); then({ lat: coords.latitude, lng: coords.longitude }); },
      () => { setBusy(false); setError("We can\u2019t see where you are. Point to it on the map instead."); }, { enableHighAccuracy: true, maximumAge: 30_000, timeout: 12_000 });
  };
  const find = async () => {
    setBusy(true); setError(null);
    const r = await findPlaces(`${street}, ${city}`).catch(() => null), first = r?.ok ? r.data[0] : null;
    setBusy(false);
    if (first) return open({ at: "pin", how: "address", spot: { lat: first.place.lat, lng: first.place.lng } }, true);
    if (r && !r.ok) return setError(r.error);
    setError("We can\u2019t find that address. Try only the street and the city, or point to it on the map.");
  };
  const add = async (how: How) => {
    if (!spot || busy) return;
    const place: Place = { ...spot, country: here?.country ?? undefined, city: here?.city ?? (city.trim() || undefined), address: (!noStreet(list.categoryKey, one) && street.trim()) || undefined };
    setBusy(true); setError(null);
    const near = await closeBy(list.id, spot.lat, spot.lng).catch(() => null);
    setBusy(false);
    if (!near) return setError(OFFLINE);
    if (near.length) return setStep({ at: "close", how, place, near });
    void adding.add(`${spot.lat} ${spot.lng}`, how, place, name.trim() || null, distance);
  };
  const back = () => { setError(null); if (step.at === "how") onBack(); else setStep({ at: "how" }); };
  const title = step.at === "pin" ? "Where is it?" : step.at === "close" ? "Is it one of these?" : `Add ${word}`;
  const wait = busy || !!adding.busy, bad = error ?? adding.error, ready = !!spot && (chain ? !!street.trim() : !!name.trim()) && (!distances || !!distance);
  const field = (label: string, value: string, set: (v: string) => void, max: number, more?: { auto?: boolean }) => (
    <label className="mt-3 block"><span className="mb-1.5 block text-sm font-medium text-mut">{label}</span><input value={value} maxLength={max} autoFocus={more?.auto} onChange={(e) => set(e.target.value)} className={inputClass} /></label>
  );
  return (
    <div>
      <h2 className="flex min-h-11 items-center gap-1 font-display text-xl font-semibold tracking-[-0.02em]">
        <button type="button" onClick={back} aria-label="Back" className="-ml-3 inline-flex size-11 items-center justify-center text-mut"><CaretLeft size={18} weight="bold" aria-hidden /></button>{title}</h2>
      {step.at === "how" && (
        <ul className={`${card} mt-2`}>
          <Way icon={<Crosshair size={22} aria-hidden />} text={"I\u2019m here now"} disabled={wait} onClick={() => locate((s) => open({ at: "pin", how: "here", spot: s }))} />
          <Way icon={<MapPin size={22} aria-hidden />} text="Point to it on the map" disabled={wait} onClick={() => open({ at: "pin", how: "pin", spot: around, wide: true })} />
          <Way icon={<PencilSimple size={22} aria-hidden />} text="Type the address" disabled={wait} onClick={() => { setError(null); setStreet(chain ? typed : ""); setStep({ at: "address" }); }} />
        </ul>
      )}
      {step.at === "address" && (
        <form onSubmit={(e) => { e.preventDefault(); if (!wait && street.trim() && city.trim()) void find(); }}>
          {field("Street and number", street, setStreet, 200, { auto: true })}{field("City", city, setCity, 100)}
          <button type="submit" disabled={wait || !street.trim() || !city.trim()} className="btn mt-4 w-full rounded-full! disabled:opacity-50">{busy ? "Looking" : "Find it"}</button>
        </form>
      )}
      {step.at === "pin" && (
        <>
          <PinMap at={step.spot} wide={step.wide} height={260} onSpot={atSpot}>
            <button type="button" disabled={wait} onClick={() => locate((s) => { setStep({ ...step, spot: s, wide: false }); atSpot(s); })} aria-label="Go to where I am" className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-card shadow"><Crosshair size={20} aria-hidden /></button>
          </PinMap>
          {!chain && field("Name", name, setName, 200)}
          {distances && (
            <div role="group" aria-label="Distance" className="mt-3"><span className="mb-1.5 block text-sm font-medium text-mut">Distance</span>
              <div className="flex flex-wrap gap-2">{distances.map((d) => (
                <button key={d} type="button" aria-pressed={d === distance} onClick={() => setFar(d)} className={`tap-tall inline-flex min-h-10 items-center rounded-full border px-3.5 text-[15px] font-medium ${d === distance ? "border-acc bg-tint text-tk" : "border-cl bg-card text-ink"}`}>{d}</button>
              ))}</div>
            </div>
          )}
          {!noStreet(list.categoryKey, one) && field("Street", street, (v) => { setStreet(v); setMine(true); }, 200)}
          <p className="min-h-7 px-1 pt-2 text-sm text-mut">{[here?.city, here?.land].filter(Boolean).join(", ")}</p>
          <button type="button" disabled={wait || !ready} onClick={() => void add(step.how)} className="btn mt-2 w-full rounded-full! disabled:opacity-50">Add this {one}</button>
        </>
      )}
      {step.at === "close" && (
        <>
          <ul className={`${card} mt-2`}>
            {step.near.map((n) => (
              <li key={n.id} className="border-b border-line last:border-b-0"><button type="button" disabled={wait} onClick={() => void adding.have(n.id, n.name)} className={`${row} ${adding.busy === n.id ? "animate-pulse" : ""}`}>
                <CategoryTile categoryKey={list.categoryKey ?? "other"} size={32} /><span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{n.name}</span><span className="block truncate text-sm text-mut">{[n.line, `${n.metres} m from there`].filter(Boolean).join(" \u00b7 ")}</span></span></button></li>
            ))}
          </ul>
          <button type="button" disabled={wait} onClick={() => void adding.add(`${step.place.lat} ${step.place.lng}`, step.how, step.place, name.trim() || null, distance)} className="btn mt-4 w-full rounded-full! disabled:opacity-50">No, it&rsquo;s another one</button>
        </>
      )}
      {bad && <p role="alert" className="px-1 pt-3 text-sm">{bad}</p>}
    </div>
  );
}
