"use client";

import { useEffect, useState, useTransition } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  CalendarBlank, Camera, Check, Coffee, Lock, NotePencil, Star, Ticket, Users, Armchair, Trophy, Car, Hash, AirplaneTilt, Timer, Receipt,
} from "@phosphor-icons/react";
import { removeLog, saveLog, type LogInput, type Progress, type SaveResult } from "@/app/actions";
import { CURRENCIES, readPrice } from "@/lib/currency";
import { MODE_LABEL } from "@/lib/log-lines";
import type { EntityLog, FieldDef } from "@/lib/data";

type Props = {
  entityId: string; fields: FieldDef[];
  venues: { name: string; city?: string; wikidata?: string }[];
  generations: { from: number; name?: string }[];
  /** Plane types: the versions to pick from. */ versions: string[];
  /** What people pay with there. */ currency: string;
  /** The log being edited, or none for a new one. */
  edit?: EntityLog | null;
  /** A new visit beside the ones there are, instead of the details of a bare tick. */ another?: boolean;
  /** On the page of a thing: shows everything that is filled in, and the save button only once something changed. */
  standing?: boolean;
  /** Removing is offered elsewhere. */ keep?: boolean;
  /** Something is filled in that isn't saved yet, or no longer. */ onChanged?: (changed: boolean) => void;
  onSaved: (removed: boolean, moved: Progress[]) => void; /** It finished a list, which opens now. */ onLeave?: () => void;
};

const ICON: Record<string, typeof Star> = {
  rating: Star, note: NotePencil, companions: Users, visibility: Lock, photos: Camera, date: CalendarBlank,
  stand: Armchair, series: Trophy, venue: Ticket, best_dish: Coffee, generation: Car, progress: Hash, mode: Car,
  flight: AirplaneTilt, cabin: Armchair, version: AirplaneTilt, lap_time: Timer, price: Receipt,
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((i) => {
        const full = value >= i * 2, half = value === i * 2 - 1;
        return (
          <span key={i} className="relative size-9">
            <Star size={36} weight={full ? "fill" : "regular"} className={full || half ? "text-acc" : "text-ring"} />
            {half && <span className="absolute inset-0 w-1/2 overflow-hidden text-acc"><Star size={36} weight="fill" /></span>}
            <button type="button" aria-label={`${i - 0.5} stars`} className="absolute inset-y-0 left-0 w-1/2" onClick={() => onChange(i * 2 - 1)} />
            <button type="button" aria-label={`${i} stars`} className="absolute inset-y-0 right-0 w-1/2" onClick={() => onChange(i * 2)} />
          </span>
        );
      })}
    </div>
  );
}

/** The questions of a log, with its save button. It is ticked already, so it never asks been or want to go. */
export function LogForm({ entityId, fields, venues, generations, versions, currency, edit, another = false, standing = false, keep = false, onChanged, onSaved, onLeave }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const now = new Date().getFullYear();
  const ef = (edit?.fields ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof ef[k] === "string" ? (ef[k] as string) : "");
  const prog = (ef.progress ?? {}) as { done?: number; total?: number | null };
  // A new log starts at this year; an edited one keeps its own date, or none.
  const [was, setWas] = useState({
    status: (edit?.status === "wishlisted" ? "wishlisted" : "logged") as "logged" | "wishlisted",
    year: (edit ? edit.year ?? "" : now) as number | "", month: (edit?.month ?? "") as number | "", day: (edit?.day ?? "") as number | "",
    rating: edit?.rating ?? 0, note: edit?.note ?? "", private: edit?.private ?? false, mode: edit?.mode ?? "",
    companions: (edit?.companions ?? []).join(", "), series: str("series"), stand: str("stand"), best_dish: str("best_dish"),
    venue: typeof ef.venue === "object" && ef.venue ? ((ef.venue as { name?: string }).name ?? "") : str("venue"),
    generation: (typeof ef.generation === "number" ? ef.generation : "") as number | "",
    flight: str("flight"), cabin: str("cabin"), version: str("version"), lap_time: str("lap_time"),
    price: edit?.price ? String(edit.price.amount) : "", currency: edit?.price?.currency ?? currency,
    progressDone: (prog.done ?? "") as number | "", progressTotal: (prog.total ?? "") as number | "",
  });
  const [v, setV] = useState(was);
  const changed = !edit || JSON.stringify(v) !== JSON.stringify(was);
  useEffect(() => { onChanged?.(changed); }, [changed, onChanged]);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((o) => ({ ...o, [k]: val }));

  const filled = (k: string) =>
    k === "visibility" ? v.private : k === "progress" ? v.progressDone !== "" || v.progressTotal !== "" : !!(v as Record<string, unknown>)[k];
  const shown = fields.filter((f) => f.key !== "photos" && f.key !== "status"); // photos have a row of their own on the page
  const [open, setOpen] = useState<Set<string>>(() => new Set(standing ? shown.map((f) => f.key).filter(filled) : []));
  const first = shown.filter((f) => f.placement === "first" || open.has(f.key));
  const later = shown.filter((f) => f.placement !== "first" && !open.has(f.key) && (f.key !== "generation" || generations.length) && (f.key !== "version" || versions.length));

  function field(f: FieldDef) {
    const label = <span className="mb-1 block text-sm font-medium text-mut">{f.label}</span>;
    const input = "min-h-11 w-full rounded-tabs border border-cl bg-card px-3 text-base";
    switch (f.key) {
      case "date":
        return (
          <div key={f.key}>{label}
            <div className="flex gap-2">
              <select aria-label="Year" className={input} value={v.year} onChange={(e) => set("year", e.target.value ? Number(e.target.value) : "")}>
                <option value="">Year</option>
                {Array.from({ length: now - 1899 }, (_, i) => now - i).map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <select aria-label="Month" className={input} value={v.month} onChange={(e) => set("month", e.target.value ? Number(e.target.value) : "")}>
                <option value="">Month</option>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              {v.month !== "" && (
                <select aria-label="Day" className={input} value={v.day} onChange={(e) => set("day", e.target.value ? Number(e.target.value) : "")}>
                  <option value="">Day</option>
                  {Array.from({ length: v.month ? new Date(Number(v.year) || 2000, Number(v.month), 0).getDate() : 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              )}
            </div>
          </div>
        );
      case "rating":
        return <div key={f.key}>{label}<Stars value={v.rating} onChange={(n) => set("rating", n)} /></div>;
      case "visibility":
        return (
          <label key={f.key} className="flex min-h-11 items-center justify-between text-sm text-mut">
            Private, only you see this log
            <input type="checkbox" className="size-5 accent-[var(--acc)]" checked={v.private} onChange={(e) => set("private", e.target.checked)} />
          </label>
        );
      case "mode":
        return (
          <div key={f.key} className="flex rounded-tabs bg-segb p-1" role="radiogroup" aria-label={f.label}>
            {(f.options as string[]).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={v.mode === m} onClick={() => set("mode", m)}
                className={`min-h-10 flex-1 rounded-[11px] text-[15px] font-medium ${v.mode === m ? "bg-sel shadow-sm" : "text-mut"}`}>
                {MODE_LABEL[m] ?? m}
              </button>
            ))}
          </div>
        );
      case "series":
        return (
          <div key={f.key}>{label}
            <select className={input} value={v.series} onChange={(e) => set("series", e.target.value)}>
              <option value="">Pick a series</option>
              {(f.options as string[]).map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
        );
      case "venue":
        return (
          <div key={f.key}>{label}
            <input className={input} list={`venues-${entityId}`} value={v.venue} placeholder="Theatre" onChange={(e) => set("venue", e.target.value)} />
            <datalist id={`venues-${entityId}`}>{venues.map((x) => <option key={x.name} value={x.name}>{x.city}</option>)}</datalist>
          </div>
        );
      case "generation":
        if (!generations.length) return null;
        return (
          <div key={f.key}>{label}
            <select className={input} value={v.generation} onChange={(e) => set("generation", e.target.value ? Number(e.target.value) : "")}>
              <option value="">Not sure</option>
              {generations.map((g) => <option key={g.from} value={g.from}>from {g.from}{g.name ? ` (${g.name})` : ""}</option>)}
            </select>
          </div>
        );
      case "flight": case "cabin": case "version": {
        const key = f.key as "flight" | "cabin" | "version";
        const options = key === "version" ? versions : (f.options as string[]);
        if (!options.length) return null;
        return (
          <div key={f.key}>{label}
            <select className={input} value={v[key]} onChange={(e) => set(key, e.target.value)}>
              <option value="">{key === "version" ? "Not sure" : "Pick one"}</option>
              {options.map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
        );
      }
      case "lap_time":
        return <div key={f.key}>{label}<input className={input} value={v.lap_time} placeholder="0:45.3" onChange={(e) => set("lap_time", e.target.value)} /></div>;
      case "price":
        return (
          <div key={f.key}>{label}
            <div className="flex gap-2">
              <input className={input} inputMode="decimal" autoComplete="off" aria-label={f.label} aria-describedby={`price-${entityId}`} value={v.price} placeholder="0.00" onChange={(e) => { setError(null); set("price", e.target.value); }} />
              <select aria-label="Currency" className={`${input} max-w-28`} value={v.currency} onChange={(e) => set("currency", e.target.value)}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <span id={`price-${entityId}`} className="mt-1 block text-[13px] text-mut">Only you see what you paid</span>
          </div>
        );
      case "progress":
        return (
          <div key={f.key}>{label}
            <div className="flex items-center gap-2">
              <input type="number" min={0} inputMode="numeric" aria-label="Done" className={input} value={v.progressDone} onChange={(e) => set("progressDone", e.target.value ? Number(e.target.value) : "")} />
              <span className="text-mut">of</span>
              <input type="number" min={0} inputMode="numeric" aria-label="Total" className={input} value={v.progressTotal} onChange={(e) => set("progressTotal", e.target.value ? Number(e.target.value) : "")} />
            </div>
          </div>
        );
      case "companions":
        return <div key={f.key}>{label}<input className={input} value={v.companions} placeholder="Names, separated by commas" onChange={(e) => set("companions", e.target.value)} /></div>;
      case "stand":
        return (
          <div key={f.key}>{label}
            <input className={input} list={`opts-${f.key}`} value={v.stand} onChange={(e) => set("stand", e.target.value)} />
            <datalist id={`opts-${f.key}`}>{(f.options as string[]).map((o) => <option key={o} value={o} />)}</datalist>
          </div>
        );
      case "note": case "best_dish":
        return <div key={f.key}>{label}<input className={input} value={v[f.key]} onChange={(e) => set(f.key as "note", e.target.value)} /></div>;
      default:
        return null;
    }
  }

  function submit() {
    setError(null);
    const fieldsOut: Record<string, unknown> = {};
    if (v.series) fieldsOut.series = v.series;
    if (v.stand) fieldsOut.stand = v.stand;
    if (v.best_dish) fieldsOut.best_dish = v.best_dish;
    if (v.generation !== "") fieldsOut.generation = v.generation;
    for (const k of ["flight", "cabin", "version", "lap_time"] as const) if (v[k]) fieldsOut[k] = v[k];
    if (v.venue) {
      const hit = venues.find((x) => x.name === v.venue);
      fieldsOut.venue = hit ?? { name: v.venue };
    }
    if (v.progressDone !== "" || v.progressTotal !== "") fieldsOut.progress = { done: v.progressDone || 0, total: v.progressTotal || null };
    const paid = readPrice(v.price);
    if (v.price.trim() && !paid) { setError("That price is not a number."); return; }
    const wish = v.status === "wishlisted";
    const input: LogInput = {
      entityId, logId: edit?.id, another, status: v.status, year: wish ? null : v.year || null, month: wish ? null : v.month || null, day: wish ? null : v.day || null,
      rating: v.rating || null, note: v.note, private: v.private, mode: v.mode || null,
      companions: v.companions.split(","), fields: fieldsOut, price: paid ? { amount: paid, currency: v.currency } : null,
    };
    start(async () => {
      const res = await saveLog(input).catch((e: unknown): SaveResult => {
        unstable_rethrow(e); // Signed out: on to the sign-in page.
        return { ok: false, error: "Could not save. Check your connection and try again." };
      });
      if (!res.ok) { setError(res.error ?? "Could not save."); return; }
      setWas(v);
      // Finishing a list you follow opens it, with its badge and this row lit; no message.
      if (res.finished) { onLeave?.(); router.push(`/l/${res.finished}?finished=1&lit=${entityId}`); return; }
      onSaved(false, res.moved ?? []);
    });
  }

  const [sure, setSure] = useState(false);
  function remove() {
    if (!edit) return;
    start(async () => {
      const res = await removeLog(edit.id).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
      if (!res.ok) { setError("Could not remove it."); return; }
      onSaved(true, []);
    });
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        {first.map(field)}
      </div>
      {(later.length > 0 || !standing || changed) && <div className="mt-3.5 flex min-h-12 items-center gap-2">
        <div className="flex flex-1 flex-wrap gap-2">
          {later.map((f) => {
            const I = ICON[f.key] ?? NotePencil;
            return (
              <button key={f.key} type="button" aria-label={f.label} title={f.label}
                onClick={() => setOpen(new Set(open).add(f.key))}
                className={`inline-flex size-11 items-center justify-center rounded-full border ${filled(f.key) ? "border-acc bg-tint text-tk" : "border-cl text-mut"}`}>
                <I size={20} />
              </button>
            );
          })}
        </div>
        {(!standing || changed) && (
          <button type="button" onClick={submit} disabled={pending} aria-label="Save"
            className="btn inline-flex size-12 shrink-0 items-center justify-center rounded-full disabled:opacity-60">
            <Check size={22} weight="bold" />
          </button>
        )}
      </div>}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--motor-deep)]">{error}</p>}
      {edit && !keep && (
        <div className="mt-3 border-t border-line pt-1.5">
          {sure ? (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm text-mut">Remove this log and its photos?</span>
              <button type="button" onClick={() => setSure(false)} className="min-h-11 rounded-full px-4 text-sm font-medium text-mut">Keep</button>
              <button type="button" disabled={pending} onClick={remove}
                className="min-h-11 rounded-full bg-[var(--motor-deep)] px-4 text-sm font-semibold text-card disabled:opacity-60">Remove</button>
            </div>
          ) : (
            <button type="button" onClick={() => setSure(true)} className="min-h-11 text-sm font-medium text-[var(--motor-deep)]">Remove this log</button>
          )}
        </div>
      )}
    </>
  );
}
