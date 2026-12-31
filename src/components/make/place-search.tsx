"use client";

import { useState, useTransition } from "react";
import { CaretLeft, MagnifyingGlass, MapPin } from "@phosphor-icons/react";
import { findPlaces } from "@/app/place-actions";
import { inputClass } from "@/components/admin/ui";
import type { Place } from "@/lib/own-lists";
import type { FoundPlace } from "@/lib/places";
import { useLive } from "@/lib/use-live";

const row = "flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-bg";

/**
 * Finds a place or an address on OpenStreetMap. When the place itself is not there, its address gives the spot and the
 * name stays what you typed. It searches while you type (`/places/live`), else once per tap. `onPlain` adds the name without a place.
 */
export function PlaceSearch({ start: first, pending, onPick, onPlain, onBack }: {
  start: string; pending: boolean; onPick: (name: string, place: Place, type?: string) => void; onPlain?: (name: string) => void; onBack: () => void;
}) {
  const [q, setQ] = useState(first);
  /** Set once you say none of the places is it: from then on you look for its address. */
  const [name, setName] = useState<string | null>(null);
  const [found, setFound] = useState<{ q: string; places: FoundPlace[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pressed, start] = useTransition();
  const live = useLive<FoundPlace>(q, null, true);
  const look = () => {
    if (q.trim().length < 2) return;
    start(async () => {
      setError(null);
      const r = await findPlaces(q).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      if (r.ok) setFound({ q: q.trim(), places: r.data }); else { setFound(null); setError(r.error); }
    });
  };
  const byAddress = name !== null;
  // A tap on the button looks further, and goes before what came while typing.
  const shown = found && (!live.rows || found.q === q.trim()) ? found : live.rows ? { q: q.trim(), places: live.rows } : null, busy = pressed || (live.busy && !shown);
  return (
    <div className="mt-2 overflow-hidden rounded-card border border-edge bg-card">
      <div className="flex items-center gap-1 border-b border-line py-1 pl-1 pr-4">
        <button type="button" onClick={() => (byAddress ? (setName(null), setQ(first), setFound(null)) : onBack())} aria-label="Back" className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><CaretLeft size={18} aria-hidden /></button>
        <h3 className="min-w-0 truncate font-medium">{byAddress ? "Where is it?" : "Find it on the map"}</h3>
      </div>
      <div className="grid gap-3 p-4">
        {byAddress && <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">Name</span><input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>}
        <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">{byAddress ? "Address" : "Name, with the city if you know it"}</span>
          <span className="flex gap-2">
            {/* No form of its own: this can stand inside one. */}
            <input key={byAddress ? "address" : "name"} autoFocus value={q} maxLength={120} enterKeyHint="search" placeholder={byAddress ? "Street and number, city" : undefined}
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); look(); } }} className={inputClass} />
            <button type="button" onClick={look} disabled={pressed || q.trim().length < 2} aria-label="Find" className="btn inline-flex size-11 shrink-0 items-center justify-center !p-0 disabled:opacity-50"><MagnifyingGlass size={20} aria-hidden /></button>
          </span></label>
        {(busy || error) && <p role={error && !busy ? "alert" : "status"} className="text-sm text-mut">{busy ? "Looking" : error}</p>}
      </div>
      {shown && !busy && (
        <ul className="border-t border-line">
          {shown.places.map((p, i) => (
            <li key={i} className="border-b border-line last:border-b-0">
              <button type="button" disabled={pending || (byAddress && !name.trim())} className={row}
                // By address, the building found there is not the thing itself: keep the spot, not its id.
                onClick={() => { if (byAddress) { onPick(name.trim(), { ...p.place, osm: undefined }); } else onPick(p.name, p.place, p.type); }}>
                <MapPin size={20} className="shrink-0 text-tk" aria-hidden />
                <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{p.name}</span>{p.line && <span className="line-clamp-2 text-sm text-mut">{p.line}</span>}</span>
              </button>
            </li>
          ))}
          {!shown.places.length && <li className="border-b border-line px-4 py-4 text-sm text-mut">Nothing found for “{shown.q}”. {byAddress ? "Try it with only the street and the city." : "Try it with the city behind it."}</li>}
          {!byAddress && (
            <li className="border-b border-line last:border-b-0"><button type="button" onClick={() => { setName(first); setQ(""); setFound(null); }} className={`${row} font-medium text-acc`}>None of these, use an address</button></li>
          )}
          {byAddress && onPlain && (
            <li className="border-b border-line last:border-b-0"><button type="button" disabled={pending || !name.trim()} onClick={() => onPlain(name.trim())} className={`${row} font-medium text-acc`}>Add it without a place</button></li>
          )}
        </ul>
      )}
      <p className="border-t border-line px-4 py-2.5 text-xs text-mut">Places from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a>{shown && shown !== found && <>, <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">Powered by Geoapify</a></>}</p>
    </div>
  );
}
