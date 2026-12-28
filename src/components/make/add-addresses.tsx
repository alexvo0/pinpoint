"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CaretRight, Check, MapPin } from "@phosphor-icons/react";
import { findAddresses, saveAddresses } from "@/app/own-list-actions";
import { PlaceSearch } from "@/components/make/place-search";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { OwnList, Place, Unplaced } from "@/lib/own-lists";

type Thing = Unplaced["things"][number];

/** One line while you edit a list of places, for what has no address yet (Alex, 28 Dec 2026). */
export function AddAddresses({ list, things }: { list: Pick<OwnList, "id" | "name">; things: Thing[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="mb-3 flex min-h-14 w-full items-center gap-3 rounded-card border border-edge bg-card px-4 text-left">
        <MapPin size={21} className="shrink-0 text-tk" aria-hidden /><span className="flex-1 font-medium">Add addresses</span><CaretRight size={15} className="text-mut" aria-hidden />
      </button>
      {open && <Where list={list} things={things} onClose={() => setOpen(false)} />}
    </>
  );
}

const lineOf = (p: Place) => [p.address, p.city].filter(Boolean).join(", ") || "On the map";
/** What we found for each of them, to check: a tick means it goes on. What we don't find gets its address typed. */
function Where({ list, things, onClose }: { list: Pick<OwnList, "id" | "name">; things: Thing[]; onClose: () => void }) {
  const router = useRouter(), options = useId();
  const [city, setCity] = useState<string | null>(null), [cities, setCities] = useState<string[]>([]), [changing, setChanging] = useState(false), [typed, setTyped] = useState("");
  const [turn, setTurn] = useState<{ city: string | null; n: number }>({ city: null, n: 0 }), [busy, setBusy] = useState(true), [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Record<string, { place: Place; line: string }>>({}), [own, setOwn] = useState<Record<string, { place: Place; line: string }>>({}), [off, setOff] = useState<string[]>([]);
  const [asking, setAsking] = useState<Thing | null>(null), [pending, start] = useTransition();
  useEffect(() => {
    let live = true;
    findAddresses(things.map((t) => t.name), list.name, turn.city).then((r) => {
      if (!live) return;
      setBusy(false);
      if (!r.ok) return setError(r.error);
      setError(null); setCity(r.data.city); setCities(r.data.cities); setChanging(!r.data.city);
      setFound(Object.fromEntries(things.flatMap((t, i) => { const f = r.data.found[i]; return f ? [[t.id, { place: f.place, line: f.line }]] : []; })));
    }, () => { if (live) { setBusy(false); setError("No connection. Try again."); } });
    return () => { live = false; };
  }, [things, list.name, turn]);
  const at = (t: Thing) => own[t.id] ?? found[t.id];
  const on = things.filter((t) => at(t) && !off.includes(t.id));
  const known = cities.find((c) => c.toLowerCase() === typed.trim().toLowerCase());
  const look = () => { if (known) { setBusy(true); setChanging(false); setTurn({ city: known, n: turn.n + 1 }); } };
  const save = (end: () => void) => start(async () => {
    const r = await saveAddresses(list.id, on.map((t) => ({ id: t.id, place: at(t).place }))).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    showToast({ title: r.data === 1 ? "1 address added" : `${r.data} addresses added` });
    end(); router.refresh();
  });
  if (asking) return (
    <Sheet title={asking.name} onClose={onClose}>
      <PlaceSearch start={asking.address ?? (city ? `${asking.name}, ${city}` : asking.name)} pending={false} onBack={() => setAsking(null)}
        onPick={(name, place) => { setOwn({ ...own, [asking.id]: { place, line: place.address ? lineOf(place) : name } }); setOff(off.filter((x) => x !== asking.id)); setAsking(null); }} />
    </Sheet>
  );
  return (
    <Sheet title="Where are these?" onClose={onClose} foot={() => (
      <button type="button" disabled={pending || busy || !on.length} className="btn w-full disabled:opacity-50" onClick={(e) => { const box = e.currentTarget; save(() => box.closest("dialog")?.close()); }}>
        {pending ? "Adding" : on.length === 1 ? "Add 1 address" : `Add ${on.length || ""} addresses`}</button>
    )}>
      {changing ? (
        <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); look(); }}>
          <input autoFocus={!!city} value={typed} list={options} onChange={(e) => setTyped(e.target.value)} placeholder="In which city?" aria-label="City" autoComplete="off" className="min-h-12 min-w-0 flex-1 rounded-tabs border border-cl bg-card px-3.5 text-base placeholder:text-mut" />
          <datalist id={options}>{cities.map((c) => <option key={c} value={c} />)}</datalist>
          <button type="submit" disabled={!known} className="btn min-h-12 px-5 disabled:opacity-50">Find</button>
        </form>
      ) : city && (
        <div className="mb-3 flex min-h-12 items-center gap-2.5 rounded-tabs border border-cl bg-card pl-3.5">
          <MapPin size={20} className="shrink-0 text-mut" aria-hidden /><span className="flex-1">{city}</span>
          <button type="button" onClick={() => { setTyped(""); setChanging(true); }} className="min-h-12 px-3.5 text-sm font-medium text-acc">Change</button>
        </div>
      )}
      {changing && typed.trim().length > 2 && !cities.some((c) => c.toLowerCase().startsWith(typed.trim().toLowerCase())) && <p role="status" className="mb-3 px-1 text-sm text-mut">We don’t know the addresses there yet. Type them one by one below.</p>}
      <ul aria-busy={busy} className="overflow-hidden rounded-card border border-edge bg-card">
        {things.map((t) => {
          const spot = busy ? undefined : at(t), ticked = !!spot && !off.includes(t.id);
          return (
            <li key={t.id} className="flex min-h-[62px] items-center gap-2 border-b border-line pl-4 pr-1.5 last:border-b-0">
              <span className="min-w-0 flex-1 py-2 leading-snug">
                <b className="block font-medium [overflow-wrap:anywhere]">{t.name}</b>
                {spot ? <span className="block truncate text-sm text-mut">{spot.line}</span> : busy ? <span className="block text-sm text-mut">Looking</span> : t.address ? <span className="block truncate text-sm text-mut">{t.address}</span> : null}
                {!busy && (!spot || !ticked) && <button type="button" onClick={() => setAsking(t)} className="tap-tall relative text-sm font-medium text-acc">{t.address ? "Find it on the map" : "Type the address"}</button>}
              </span>
              {spot && <button type="button" role="checkbox" aria-checked={ticked} aria-label={`${t.name}, ${spot.line}`} onClick={() => setOff(ticked ? [...off, t.id] : off.filter((x) => x !== t.id))} className="grid size-11 shrink-0 place-items-center">
                <span className={`grid size-[26px] place-items-center rounded-tick border-2 ${ticked ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" aria-hidden /></span></button>}
            </li>
          );
        })}
      </ul>
      {things.length === 100 && <p className="mt-2 px-1 text-sm text-mut">These are the first 100. The rest come after.</p>}
      {error && <p role="alert" className="mt-3 px-1 text-sm font-medium text-bad">{error}</p>}
      {Object.keys(found).length > 0 && !busy && <p className="mt-3 px-1 text-xs text-mut">Places from <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer" className="underline">Overture Maps</a></p>}
    </Sheet>
  );
}
