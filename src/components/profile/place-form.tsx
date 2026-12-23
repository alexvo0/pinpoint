"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import { Check, X } from "@phosphor-icons/react";
import { findPlaces, setMyPlace } from "@/app/near-actions";
import { Flag } from "@/components/flag";
import { showToast } from "@/components/toast";
import type { Audience, MyPlace } from "@/lib/nearby";

const WHO: { key: Audience; label: string }[] = [{ key: "friends", label: "Friends" }, { key: "public", label: "Everyone" }, { key: "private", label: "Only me" }];
type Hit = Awaited<ReturnType<typeof findPlaces>>[number];

/** The country and city on your profile. A city brings its country; a country can stand alone. */
export function PlaceForm({ place }: { place: MyPlace | null }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; hits: Hit[] }>({ q: "", hits: [] });
  const [who, setWho] = useOptimistic<Audience>(place?.audience ?? "friends");
  const [pending, start] = useTransition();
  const now = place?.cityId ?? place?.countryId ?? null, term = q.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let old = false;
    const t = setTimeout(async () => { const hits = await findPlaces(term).catch(() => []); if (!old) setFound({ q: term, hits }); }, 250);
    return () => { old = true; clearTimeout(t); };
  }, [term]);
  const save = (id: string | null, audience?: Audience) => start(async () => {
    if (audience) setWho(audience);
    const r = await setMyPlace(id, audience).catch(() => ({ ok: false }));
    if (r.ok) setQ(""); else showToast({ title: "That didn't save", line: "Please try again" });
  });
  return (
    <div className="space-y-4 pb-2">
      {now && (
        <div className="flex min-h-14 items-center gap-3 rounded-card border border-cl bg-card pl-4 pr-1.5">
          <Flag code={place!.code} strong />
          <span className="min-w-0 flex-1 font-medium">{[place!.city, place!.country].filter(Boolean).join(", ")}</span>
          {place!.cityId && place!.countryId && (
            <button type="button" disabled={pending} onClick={() => save(place!.countryId)} className="min-h-11 px-2 text-sm font-medium text-acc">Only country</button>
          )}
          <button type="button" disabled={pending} onClick={() => save(null)} aria-label="Take it off" className="grid size-11 place-items-center rounded-full text-mut"><X size={18} /></button>
        </div>
      )}
      <label className="block text-sm text-mut">City or country
        <input value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" enterKeyHint="search" maxLength={60}
          className="mt-1 min-h-11 w-full rounded-tabs border border-cl bg-card px-3 text-base text-ink" />
      </label>
      {term.length >= 2 && found.q === term && (
        found.hits.length ? (
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {found.hits.map((h) => (
              <li key={h.id} className="border-b border-line last:border-b-0">
                <button type="button" disabled={pending} onClick={() => save(h.id)} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left">
                  <Flag code={h.code} strong />
                  <span className="min-w-0 flex-1 font-medium">{h.name}</span>
                  <span className="text-sm text-mut">{h.country ? "Country" : "City"}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="px-1 text-sm text-mut">Nothing found.</p>
      )}
      {now && (
        <div role="radiogroup" aria-label="Who sees it">
          <p className="mb-1.5 px-1 text-sm font-medium text-mut">Who sees it</p>
          <div className="overflow-hidden rounded-card border border-cl bg-card">
            {WHO.map((w) => (
              <button key={w.key} type="button" role="radio" aria-checked={who === w.key} onClick={() => save(now, w.key)}
                className="flex min-h-[52px] w-full items-center border-b border-line px-4 text-left font-medium last:border-b-0">
                <span className="flex-1">{w.label}</span>{who === w.key && <Check size={18} weight="bold" className="text-acc" aria-hidden />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
