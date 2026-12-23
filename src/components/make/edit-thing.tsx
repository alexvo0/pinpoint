"use client";

import { useEffect, useState, useTransition, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { MapPin, X } from "@phosphor-icons/react";
import { loadDetails } from "@/app/suggest-actions";
import { noteOnOwnList, saveOwnThing } from "@/app/own-list-actions";
import { CountryPick } from "@/components/country-pick";
import type { Place } from "@/lib/own-lists";
import { PlaceSearch } from "@/components/make/place-search";
import { Field, inputClass } from "@/components/admin/ui";
import { showToast } from "@/components/toast";

type Props = { ref: RefObject<HTMLDialogElement | null>; /** With a list: also the line below it there. */ listId?: string; id: string; name: string; note?: string | null; /** Added by you and used by nobody else: the name and country are yours to change. */ mine: boolean; open: boolean; onClose: () => void };

/** Your line below a thing on your list, and the name and country of something you added yourself. */
export function EditThing({ ref, listId, id, name, note, mine, open, onClose }: Props) {
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby={`edit-${id}`} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      className="mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-sheet bg-card text-left text-ink backdrop:bg-black/30 desk:mb-auto desk:max-w-md desk:rounded-map">
      {open && <Form listId={listId} id={id} name={name} note={note} mine={mine} close={() => ref.current?.close()} />}
    </dialog>
  );
}

function Form({ listId, id, name, note, mine, close }: Omit<Props, "ref" | "open" | "onClose"> & { close: () => void }) {
  const router = useRouter();
  const [v, setV] = useState(name);
  const [line, setLine] = useState(note ?? "");
  const [at, setAt] = useState<{ all: { key: string; name: string }[]; codes: string[] } | null>(null);
  const [place, setPlace] = useState<{ name: string; place: Place } | "find" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!mine) return;
    let live = true;
    loadDetails(id).then((d) => { if (live && d) setAt({ all: d.countries, codes: d.codes }); }, () => { if (live) setError("No connection. Try again."); });
    return () => { live = false; };
  }, [id, mine]);
  return (
    <form className="grid gap-4 px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-4" onSubmit={(e) => {
      e.preventDefault();
      if (mine && !at) return;
      start(async () => {
        const save = async () => {
          if (mine && at) { const r = await saveOwnThing(id, { name: v, countries: at.codes, place: place && place !== "find" ? place.place : undefined }); if (!r.ok) return r; }
          return listId ? noteOnOwnList(listId, id, line) : { ok: true as const, data: null };
        };
        const r = await save().catch(() => ({ ok: false as const, error: "No connection. Try again." }));
        if (!r.ok) return setError(r.error);
        close(); showToast({ title: "Saved" }); router.refresh();
      });
    }}>
      <div className="flex items-center gap-1">
        <h2 id={`edit-${id}`} className="flex-1 font-display text-2xl font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]">{name}</h2>
        <button type="button" aria-label="Close" onClick={close} className="-mr-3 inline-flex size-11 items-center justify-center text-mut"><X size={20} aria-hidden /></button>
      </div>
      {listId && <Field label="A line below the name, on this list"><textarea autoFocus rows={2} maxLength={200} value={line} onChange={(e) => setLine(e.target.value)} placeholder="Why it is on your list" className={`${inputClass} py-2.5`} /></Field>}
      {mine && <Field label="Name"><input required maxLength={200} value={v} onChange={(e) => setV(e.target.value)} className={inputClass} /></Field>}
      {mine && (at ? <CountryPick label="Country" countries={at.all} value={at.codes} onChange={(codes) => setAt({ ...at, codes })} /> : !error && <p className="text-sm text-mut" role="status">Loading the countries</p>)}
      {mine && at && (place === "find" ? (
        <PlaceSearch start={v} pending={pending} onBack={() => setPlace(null)}
          onPick={(name, p) => { setPlace({ name, place: p }); if (p.country) setAt({ ...at, codes: [p.country] }); }} />
      ) : (
        <button type="button" onClick={() => setPlace("find")} className="flex min-h-12 items-center gap-3 rounded-tabs border border-cl px-3.5 text-left font-medium">
          <MapPin size={20} className="shrink-0 text-tk" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{place ? [place.place.address ?? place.name, place.place.city].filter(Boolean).join(", ") : "Find it on the map"}</span>
        </button>
      ))}
      {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
      <button type="submit" disabled={pending || (mine && (!at || !v.trim()))} className="btn disabled:opacity-50">{pending ? "Saving" : "Save"}</button>
    </form>
  );
}
