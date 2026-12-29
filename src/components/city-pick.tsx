"use client";

import { useEffect, useState } from "react";
import { MapPin, NavigationArrow } from "@phosphor-icons/react";
import { logCities } from "@/app/log-actions";
import { findPlaces } from "@/app/near-actions";
import { Flag } from "@/components/flag";
import { chip } from "@/components/quick-log";

export type City = { id: string; name: string };
const regions = new Intl.DisplayNames("en", { type: "region", fallback: "code" });
const landOf = (code: string) => { try { return regions.of(code) ?? code; } catch { return code; } };

/** Where to look around instead: the cities they ticked last, or any other by name. */
export function Cities({ chosen, onPick }: { chosen: City | null; onPick: (c: City | null) => void }) {
  const [q, setQ] = useState(""), [before, setBefore] = useState<City[]>([]), [found, setFound] = useState<{ q: string; hits: (City & { code?: string | null })[] }>({ q: "", hits: [] });
  const word = q.trim();
  useEffect(() => { void logCities().then(setBefore, () => {}); }, []);
  useEffect(() => {
    if (word.length < 2) return;
    let old = false;
    const t = setTimeout(async () => {
      const hits = await findPlaces(word).catch(() => []);
      if (!old) setFound({ q: word, hits: hits.filter((h) => !h.country).slice(0, 5) });
    }, 220);
    return () => { old = true; clearTimeout(t); };
  }, [word]);
  const some: (City & { code?: string | null })[] = word.length >= 2 ? found.hits : chosen && !before.some((c) => c.id === chosen.id) ? [chosen, ...before] : before;
  // London in Canada beside the one in England: then each says where it is.
  const land = (c: City & { code?: string | null }) => (c.code && some.filter((x) => x.name === c.name).length > 1 ? c.code : null);
  return (
    <div className="mb-2 rounded-card border border-edge bg-card/70 p-2.5">
      <label className="flex min-h-11 items-center gap-2 rounded-full border border-edge bg-pill px-3 text-mut focus-within:border-acc">
        <MapPin size={18} className="shrink-0" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" enterKeyHint="search" placeholder="Another city" aria-label="Another city"
          className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
      </label>
      <div aria-live="polite" className="mt-2 flex flex-wrap gap-2">
        {word.length < 2 && <button type="button" className={chip(!chosen)} onClick={() => onPick(null)}><NavigationArrow size={14} weight="bold" aria-hidden />Near you</button>}
        {some.map((c) => <button key={c.id} type="button" className={chip(chosen?.id === c.id)} onClick={() => onPick({ id: c.id, name: c.name })}>{land(c) && <Flag code={land(c)} size={16} />}{c.name}{land(c) && <span className="sr-only">, {landOf(land(c)!)}</span>}</button>)}
        {word.length >= 2 && found.q === word && !found.hits.length && <p className="px-1 text-sm text-mut">We don&rsquo;t have a city with that name.</p>}
      </div>
    </div>
  );
}
