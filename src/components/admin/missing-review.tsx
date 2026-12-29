"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CaretRight } from "@phosphor-icons/react";
import { settleMissing } from "@/app/admin/actions";
import { CaseMap } from "@/components/admin/case-map";
import { useAct } from "@/components/admin/shell";
import { Card, inputClass, primary, secondary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import type { MissingPlace } from "@/lib/admin-types";
import { distance } from "@/lib/spot";

/** Why it isn't put on the list, as who added it reads it. */
const WHY: [string, string][] = [["Not there", "We can\u2019t find it there"], ["It has closed", "It isn\u2019t there any more"], ["Something else", "It is something else than this list is about"]];
const far = (m: number) => (m < 50 ? `${m} m` : distance(m));

/** Places people missed on a list of ours: one at a time, on the map beside what we have (Alex, 28 Dec 2026). */
export function MissingReview({ places }: { places: MissingPlace[] }) {
  const [at, setAt] = useState(0), nr = Math.min(at, places.length - 1), cur = places[nr];
  if (!cur) return <Card className="px-4 py-14 text-center text-mut">No missing places to review.</Card>;
  return (
    <section className="max-w-[640px]">
      <div className="mb-3 flex min-h-11 items-center justify-between"><h2 className="heading">Missing places</h2>
        {places.length > 1 && <span className="flex items-center gap-1 text-sm text-mut">{nr + 1} of {places.length}
          <button type="button" aria-label="Skip to the next one" onClick={() => setAt((nr + 1) % places.length)} className="inline-flex size-11 items-center justify-center text-ink"><CaretRight size={18} aria-hidden /></button></span>}
      </div>
      <One key={cur.id} p={cur} />
    </section>
  );
}

function One({ p }: { p: MissingPlace }) {
  const { act, pending } = useAct();
  const [ask, setAsk] = useState<"no" | "have" | null>(null), [own, setOwn] = useState(""), box = useRef<HTMLDivElement>(null);
  const yes = useCallback(() => act(() => settleMissing(p.list_id, p.things, "yes"), `${p.name} is on ${p.list}`), [act, p]);
  const no = (reason: string) => act(() => settleMissing(p.list_id, p.things, "no", null, reason), `${p.name} is left off`);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (pending || e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest("input,textarea,select")) return;
      if (e.key.toLowerCase() === "a") yes();
      if (e.key.toLowerCase() === "d") setAsk("no");
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [yes, pending]);
  useEffect(() => { if (ask) box.current?.scrollIntoView({ block: "nearest" }); }, [ask]);
  const near = p.near[0], chip = "tap-tall relative min-h-10 rounded-full border border-cl px-3.5 text-sm font-medium";
  const pins = [{ id: p.id, lat: p.lat, lng: p.lng }, ...p.near.slice(0, 3)];
  return (
    <Card className="p-4 desk:p-5">
      <div className="flex items-center gap-3">
        <CategoryTile categoryKey={p.type} size={44} />
        <div className="min-w-0"><h3 className="font-display text-xl font-semibold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere]"><Link href={`/admin/things/${p.id}`} className="hover:underline">{p.name}</Link></h3>
          <p className="text-sm text-mut">{[p.list, p.city].filter(Boolean).join(" \u00b7 ")}</p></div>
      </div>
      <CaseMap things={pins} className="mt-3 h-[230px]" />
      <ul className="mt-3 grid gap-1.5 text-[15px]">
        <li>Added by {p.people === 1 ? "1 person" : `${p.people} people`}{p.here && ", standing there"}</li>
        <li>{near ? <>Nearest we have: {near.name}, {far(near.metres)}</> : "We have none within 3 km"}</li>
        {p.ours && <li>Our source has it too</li>}
      </ul>
      {ask === "no" ? (
        <div ref={box} className="mt-4 scroll-mb-28">
          <h4 className="mb-2 text-sm font-medium text-mut">Why not? Who added it reads this</h4>
          <div className="flex flex-wrap gap-2">{WHY.map(([name, said]) => <button key={name} type="button" disabled={pending} onClick={() => no(said)} className={chip}>{name}</button>)}</div>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (own.trim()) no(own.trim()); }}>
            <input value={own} maxLength={300} onChange={(e) => setOwn(e.target.value)} aria-label="In your own words" placeholder="In your own words" className={inputClass} />
            <button type="submit" disabled={pending || !own.trim()} className={secondary}>Send</button>
          </form>
          <button type="button" onClick={() => setAsk(null)} className="mt-2 min-h-11 text-sm font-medium text-mut">Back</button>
        </div>
      ) : ask === "have" ? (
        <div ref={box} className="mt-4 scroll-mb-28">
          <h4 className="mb-2 text-sm font-medium text-mut">Which one is it?</h4>
          <ul className="overflow-hidden rounded-card border border-cl">
            {p.near.map((n, i) => (
              <li key={n.id} className="border-b border-line last:border-b-0"><button type="button" disabled={pending} onClick={() => act(() => settleMissing(p.list_id, p.things, "have", n.id), `${p.name} is joined with ${n.name}`)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-bg">
                <span className="w-5 text-sm text-mut">{i < 3 ? i + 2 : ""}</span><span className="min-w-0 flex-1 py-2 font-medium">{n.name}</span><span className="text-sm text-mut">{far(n.metres)}</span></button></li>
            ))}
          </ul>
          <button type="button" onClick={() => setAsk(null)} className="mt-2 min-h-11 text-sm font-medium text-mut">Back</button>
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2">
            <button type="button" disabled={pending} onClick={() => setAsk("no")} className={`${secondary} min-h-12! justify-center`}>No</button>
            <button type="button" disabled={pending} onClick={yes} className={`${primary} min-h-12! justify-center`}>Put it on the list</button>
          </div>
          {near && <button type="button" disabled={pending} onClick={() => setAsk("have")} className="mt-1 min-h-11 w-full text-center font-medium text-acc">We have it already</button>}
        </>
      )}
    </Card>
  );
}
