"use client";

import { useRef, useState, type ReactNode } from "react";
import { CaretLeft, Crosshair, MapPin, Plus, X } from "@phosphor-icons/react";
import { setSaw, setTick } from "@/app/actions";
import { addMissing, addressAt, closeBy, findMissing, sayDetail } from "@/app/missing-actions";
import { findPlaces } from "@/app/place-actions";
import { inputClass } from "@/components/admin/ui";
import { AnswerPick } from "@/components/answer-pick";
import { CategoryTile } from "@/components/icon";
import type { RowList } from "@/components/list-row";
import { PinMap } from "@/components/map/pin-map";
import type { Asked } from "@/lib/answers";
import type { LogInput } from "@/lib/log-input";
import { chainOf, noStreet, type Close, type How, type Missing } from "@/lib/missing-words";
import type { Place } from "@/lib/own-lists";
import type { FoundPlace } from "@/lib/places";
import { distanceIn, sportOf } from "@/lib/runs";
import { useLive } from "@/lib/use-live";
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
    add: (of: string, how: How, place: Place | null, name: string | null, distance?: string | null, qid?: string, /** What they filled in about it. */ details?: Record<string, string>) => run(of, () => addMissing((keys.current[of] ??= newKey()), list.id, how, place, name, distance, qid, details)),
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

/** The one thing the map can't say about what was added just now. Saves by itself, and can stay open. */
export function OneQuestion({ thing, ask }: { thing: string; ask: Asked }) {
  const [value, setValue] = useState(""), [failed, setFailed] = useState(false);
  const say = async (v: string) => {
    const was = value;
    setValue(v); setFailed(false);
    if (!(await sayDetail(thing, ask.key, v).catch(() => false))) { setValue(was); setFailed(true); }
  };
  return <><AnswerPick late start label={ask.label} answers={ask.answers ?? []} value={value} onChange={(v) => void say(v)} />{failed && <p role="alert" className="pt-2 text-sm">{OFFLINE}</p>}</>;
}

/** Whose data the places on the map are. */
export const MapCredit = ({ live }: { live: boolean }) => (
  <>From <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a>{live && <>, <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">Powered by Geoapify</a></>}</>
);

type Spot = { lat: number; lng: number };
type At = { how: "here" | "pin" | "address"; spot: Spot | null; /** Only the city is known: the map starts further out. */ wide?: boolean };
/** "Kerepesi út 9, Budapest" as the street of a place in Budapest. */
const streetOf = (text: string, city: string | null | undefined) => {
  const t = text.trim(), end = city ? `, ${city}`.toLowerCase() : "";
  return end && t.toLowerCase().endsWith(end) ? t.slice(0, -end.length).trim() : t;
};

/**
 * Adding it yourself, in one form (Alex, 31 Dec 2026): its name, where it is, and at most three details that fit the list. Only the
 * name and the place are needed. The address is found while they type, or they stand there, or they point to it. Without a place
 * (`named`, a car) only the name is.
 */
export function AddYourself({ list, word, typed, around, asks = [], named, onAdded, onBack }: {
  list: RowList; /** "a McDonald's". */ word: string; /** What was typed in the search. */ typed: string; /** The city to open the map on. */ around: Spot | null; /** The details of this list, src/lib/answers.ts. */ asks?: Asked[]; named?: boolean; onAdded: (id: string, name: string) => void; onBack: () => void;
}) {
  const chain = chainOf(list.categoryKey, list.slug), one = word.replace(/^an? /, ""), open = noStreet(list.categoryKey, one);
  const [name, setName] = useState(chain ? "" : typed), [text, setText] = useState(chain ? typed : ""), [at, setAt] = useState<At | null>(null), [land, setLand] = useState<{ city: string | null; country: string | null } | null>(null);
  const [said, setSaid] = useState<Record<string, string>>({}), [near, setNear] = useState<{ place: Place; rows: Close[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [found, setFound] = useState<{ q: string; rows: FoundPlace[] } | null>(null);
  /** Typed by hand after pointing: moving the map doesn't change it then. */
  const mine = useRef(false), auto = useRef(""), asked = useRef(0), adding = useAdd(list, onAdded);
  /** Of a run or triathlon: what the name says, until they choose. */
  const [far, setFar] = useState<string | null>(null);
  const distances = list.sport ? sportOf(list.sport).distances : null, distance = distances ? far ?? distanceIn(list.sport!, name) : null;
  const q = text.trim(), live = useLive<FoundPlace>(q, null, !named && !at), hits = at ? null : live.rows ?? (found?.q === q ? found.rows : null);
  const looking = !at && q.length > 2 && !!(hits || live.busy);

  const toSpot = (spot: Spot) => {
    setAt((a) => (a ? { ...a, spot } : a));
    const n = ++asked.current;
    void addressAt(spot.lat, spot.lng).then((a) => {
      if (n !== asked.current || !a) return;
      setLand({ city: a.city, country: a.country });
      if (mine.current) return;
      const says = [a.street, a.city].filter(Boolean).join(", "), was = auto.current;
      auto.current = says;
      // Where the map knows no street, what they typed themselves stays.
      setText((t) => (a.street || t === was ? says : t));
    }, () => {});
  };
  const locate = () => {
    if (!("geolocation" in navigator)) return setError("This device doesn\u2019t say where it is. Type the address instead.");
    setBusy(true); setError(null);
    navigator.geolocation.getCurrentPosition(({ coords }) => { setBusy(false); mine.current = false; const spot = { lat: coords.latitude, lng: coords.longitude }; setAt({ how: "here", spot }); toSpot(spot); },
      () => { setBusy(false); setError("We can\u2019t see where you are. Type the address instead."); }, { enableHighAccuracy: true, maximumAge: 30_000, timeout: 12_000 });
  };
  const point = () => { setError(null); mine.current = false; auto.current = ""; setAt({ how: "pin", spot: around, wide: true }); };
  const pick = (p: FoundPlace) => {
    setError(null); asked.current++; mine.current = true;
    setText([p.place.address ?? p.name, p.place.city].filter((x, i, all) => x && all.indexOf(x) === i).join(", "));
    setLand({ city: p.place.city ?? null, country: p.place.country ?? null }); setAt({ how: "address", spot: { lat: p.place.lat, lng: p.place.lng } });
  };
  /** Another address means another spot; after pointing only the words change. */
  const type = (v: string) => { setText(v); setError(null); if (at && at.how !== "address") mine.current = true; else setAt(null); };
  const clear = () => { asked.current++; mine.current = false; setText(""); setAt(null); setLand(null); };
  const find = async () => {
    setBusy(true); setError(null);
    const r = await findPlaces(q).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError(r?.error ?? OFFLINE);
    if (!r.data.length) return setError("We can\u2019t find that address. Point to it on the map instead.");
    setFound({ q, rows: r.data.slice(0, 5) });
  };
  const add = async () => {
    if (busy || adding.busy) return;
    if (named) return void adding.add(`name ${name.trim()}`, "name", null, name.trim(), null, undefined, said);
    if (!at?.spot) return;
    const place: Place = { ...at.spot, country: land?.country ?? undefined, city: land?.city ?? undefined, address: (!open && streetOf(text, land?.city)) || undefined };
    setBusy(true); setError(null);
    const rows = await closeBy(list.id, place.lat, place.lng).catch(() => null);
    setBusy(false);
    if (!rows) return setError(OFFLINE);
    if (rows.length) return setNear({ place, rows });
    put(at.how, place);
  };
  const put = (how: How, place: Place) => void adding.add(`${place.lat} ${place.lng}`, how, place, name.trim() || null, distance, undefined, said);
  const wait = busy || !!adding.busy, bad = error ?? adding.error, ready = (named || !!at?.spot) && (chain ? !!q : !!name.trim()) && (!distances || !!distance);
  const label = (t: string) => <span className="mb-1.5 block text-sm font-medium text-mut">{t}</span>, icon = "grid size-11 shrink-0 place-items-center";
  return (
    <div>
      <h2 className="flex min-h-11 items-center gap-1 font-display text-xl font-semibold tracking-[-0.02em]">
        <button type="button" onClick={() => { setError(null); if (near) setNear(null); else onBack(); }} aria-label="Back" className="-ml-3 inline-flex size-11 items-center justify-center text-mut"><CaretLeft size={18} weight="bold" aria-hidden /></button>{near ? "Is it one of these?" : `Add ${word}`}</h2>
      {near ? (
        <>
          <ul className={`${card} mt-2`}>
            {near.rows.map((n) => (
              <li key={n.id} className="border-b border-line last:border-b-0"><button type="button" disabled={wait} onClick={() => void adding.have(n.id, n.name)} className={`${row} ${adding.busy === n.id ? "animate-pulse" : ""}`}>
                <CategoryTile categoryKey={list.categoryKey ?? "other"} size={32} /><span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{n.name}</span><span className="block truncate text-sm text-mut">{[n.line, `${n.metres} m from there`].filter(Boolean).join(" \u00b7 ")}</span></span></button></li>
            ))}
          </ul>
          <button type="button" disabled={wait} onClick={() => put(at!.how, near.place)} className="btn mt-4 w-full rounded-full! disabled:opacity-50">No, it&rsquo;s another one</button>
        </>
      ) : (
        <form className="mt-1 grid gap-3" onSubmit={(e) => { e.preventDefault(); if (wait) return; if (ready) void add(); else if (!at && q.length > 2 && !live.on && !named) void find(); }}>
          {!chain && <label className="block">{label("Name")}<input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>}
          {!named && (
            <div>
              <label htmlFor="add-address">{label(open ? "Where" : "Address")}</label>
              <div className="flex items-center rounded-tabs border border-cl bg-card focus-within:border-acc">
                <input id="add-address" value={text} maxLength={200} autoComplete="off" enterKeyHint="search" placeholder={open ? "Town or region" : "Street and city"} onChange={(e) => type(e.target.value)} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-mut" />
                {text ? <button type="button" aria-label="Clear address" onClick={clear} className={`${icon} text-mut`}><X size={16} aria-hidden /></button>
                  : <button type="button" aria-label="I\u2019m here now" disabled={wait} onClick={locate} className={`${icon} text-tk ${busy ? "animate-pulse" : ""}`}><Crosshair size={20} aria-hidden /></button>}
              </div>
              {!at && (
                <>
                  <ul className={`${card} mt-2`}>
                    {(hits ?? []).map((p) => (
                      <li key={`${p.name} ${p.place.lat} ${p.place.lng}`} className="border-b border-line"><button type="button" onClick={() => pick(p)} className={row}><MapPin size={20} className="shrink-0 text-mut" aria-hidden />
                        <span className="min-w-0 flex-1 py-2"><span className="block truncate font-medium">{p.name}</span>{p.line && <span className="block truncate text-sm text-mut">{p.line}</span>}</span></button></li>
                    ))}
                    {live.busy ? <li role="status" className="flex min-h-14 items-center border-b border-line px-4 text-sm text-mut">Searching the map</li>
                      : hits?.length === 0 ? <li className="flex min-h-14 items-center border-b border-line px-4 text-[15px] text-mut">Nothing found</li>
                      : !hits && q.length > 2 && !live.on && <li className="border-b border-line"><button type="submit" disabled={wait || ready} className={`${row} font-medium text-acc`}>{busy ? "Searching the map" : "Search the map"}</button></li>}
                    <li><button type="button" disabled={wait} onClick={point} className={`${row} font-medium text-acc`}>Point to it on the map</button></li>
                  </ul>
                  {!!hits?.length && <p className="px-1 pt-1.5 text-sm text-mut"><MapCredit live={!!live.rows} /></p>}
                </>
              )}
            </div>
          )}
          {at && <PinMap at={at.spot} wide={at.wide} height={at.how === "pin" ? 260 : 150} onSpot={toSpot} />}
          {!looking && (
            <>
              {distances && (
                <div role="group" aria-label="Distance">{label("Distance")}
                  <div className="flex flex-wrap gap-2">{distances.map((d) => (
                    <button key={d} type="button" aria-pressed={d === distance} onClick={() => setFar(d)} className={`tap-tall inline-flex min-h-10 items-center rounded-full border px-3.5 text-[15px] font-medium ${d === distance ? "border-acc bg-tint text-tk" : "border-cl bg-card text-ink"}`}>{d}</button>
                  ))}</div>
                </div>
              )}
              {asks.map((d) => (d.answers?.length
                ? <AnswerPick key={d.key} label={d.label} answers={d.answers} value={said[d.key] ?? ""} onChange={(v) => setSaid((s) => ({ ...s, [d.key]: v }))} />
                : <label key={d.key} className="block">{label(d.label)}<input value={said[d.key] ?? ""} maxLength={100} inputMode={d.kind === "number" ? "decimal" : "text"} onChange={(e) => setSaid((s) => ({ ...s, [d.key]: e.target.value }))} className={inputClass} /></label>))}
              <button type="submit" disabled={wait || !ready} className="btn mt-1 w-full rounded-full! disabled:opacity-50">Add this {one}</button>
            </>
          )}
        </form>
      )}
      {bad && <p role="alert" className="px-1 pt-3 text-sm">{bad}</p>}
    </div>
  );
}
