import type { ReactNode } from "react";
import {
  AirplaneTilt, Armchair, Barbell, CalendarBlank, Camera, Car, Coffee, Hash, Lock, MicrophoneStage, NotePencil, Receipt, Star, Ticket, Timer, Trophy, Users,
} from "@phosphor-icons/react";
import { DateField } from "@/components/date-field";
import { ActsPick } from "@/components/acts-pick";
import { ChoicePick } from "@/components/choice-pick";
import { RatingInput } from "@/components/rating";
import { TimeField } from "@/components/time-field";
import { actsValue, choiceValue, readChoice, readChoices, type Choice } from "@/lib/choices";
import { CURRENCIES, readPrice } from "@/lib/currency";
import type { EntityLog, FieldDef } from "@/lib/data";
import type { LogInput } from "@/lib/log-input";
import { isAsked, readSaw, sawText, WATCHED } from "@/lib/venues";
import { MODE_LABEL } from "@/lib/log-lines";

// The questions of a log, one by one: for the form (log-form.tsx) and for the row of icons right after a tick (quick-log.tsx).

export const FIELD_ICON: Record<string, typeof Star> = {
  rating: Star, note: NotePencil, companions: Users, visibility: Lock, photos: Camera, date: CalendarBlank,
  stand: Armchair, series: Trophy, venue: Ticket, acts: MicrophoneStage, best_dish: Coffee, generation: Car, progress: Hash, mode: Car,
  flight: AirplaneTilt, cabin: Armchair, division: Barbell, version: AirplaneTilt, lap_time: Timer, finish_time: Timer, price: Receipt,
};


/** What is filled in, as the fields hold it. */
export function valuesOf(edit: EntityLog | null | undefined, fields: FieldDef[], currency: string, /** Where the date starts. */ year: number | "" = "") {
  const ef = (edit?.fields ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof ef[k] === "string" ? (ef[k] as string) : "");
  /** A picked answer; the year of a generation gets its name from the choices. */
  const picked = (k: string): Choice | null => {
    const c = readChoice(ef[k]);
    return c?.from != null ? fields.find((f) => f.key === k)?.choices.find((x) => x.from === c.from) ?? c : c;
  };
  const prog = (ef.progress ?? {}) as { done?: number; total?: number | null };
  return {
    status: (edit?.status === "wishlisted" ? "wishlisted" : "logged") as "logged" | "wishlisted",
    year: (edit ? edit.year ?? "" : year) as number | "", month: (edit?.month ?? "") as number | "", day: (edit?.day ?? "") as number | "",
    rating: edit?.rating ?? 0, note: edit?.note ?? "", private: edit?.private ?? false, mode: edit?.mode ?? "",
    companions: (edit?.companions ?? []).join(", "), best_dish: str("best_dish"),
    series: picked("series"), stand: picked("stand"), venue: picked("venue"), acts: readChoices(ef.acts), generation: picked("generation"), version: picked("version"),
    flight: str("flight"), cabin: str("cabin"), division: str("division"), lap_time: str("lap_time"), finish_time: str("finish_time"), saw: readSaw(ef.saw),
    price: edit?.price ? String(edit.price.amount) : "", currency: edit?.price?.currency ?? currency,
    progressDone: (prog.done ?? "") as number | "", progressTotal: (prog.total ?? "") as number | "",
  };
}
export type LogValues = ReturnType<typeof valuesOf>;

export const isFilled = (v: LogValues, k: string): boolean =>
  k === "visibility" ? v.private : k === "acts" ? v.acts.length > 0 : k === "saw" ? v.saw.length > 0 : k === "progress" ? v.progressDone !== "" || v.progressTotal !== "" : !!(v as Record<string, unknown>)[k];

/** What is asked with what is filled in so far. */
export const askedNow = (fields: FieldDef[], v: LogValues): FieldDef[] => fields.filter((f) => isAsked(f, fields, v.saw, v.acts.length > 0));

/** As the server takes it. Null: the price is no number. */
export function toInput(entityId: string, v: LogValues): LogInput | null {
  const fieldsOut: Record<string, unknown> = {};
  for (const k of ["series", "stand", "venue", "generation", "version"] as const) if (v[k]) fieldsOut[k] = choiceValue(k, v[k]);
  if (v.saw.length) fieldsOut.saw = v.saw;
  if (v.acts.length) fieldsOut.acts = actsValue(v.acts);
  if (v.best_dish) fieldsOut.best_dish = v.best_dish;
  for (const k of ["flight", "cabin", "division", "lap_time", "finish_time"] as const) if (v[k]) fieldsOut[k] = v[k];
  if (v.progressDone !== "" || v.progressTotal !== "") fieldsOut.progress = { done: v.progressDone || 0, total: v.progressTotal || null };
  const paid = readPrice(v.price);
  if (v.price.trim() && !paid) return null;
  const wish = v.status === "wishlisted";
  return {
    entityId, status: v.status, year: wish ? null : v.year || null, month: wish ? null : v.month || null, day: wish ? null : v.day || null,
    rating: v.rating || null, note: v.note, private: v.private, mode: v.mode || null,
    companions: v.companions.split(","), fields: fieldsOut, price: paid ? { amount: paid, currency: v.currency } : null,
  };
}

/** One question with its answer. `start`: somebody just asked for it. */
export function LogField({ f, v, set, entityId, start }: { f: FieldDef; v: LogValues; set: <K extends keyof LogValues>(k: K, val: LogValues[K]) => void; entityId: string; start: boolean }): ReactNode {
  const label = <span className="mb-1 block text-sm font-medium text-mut">{f.label}</span>;
  const input = "min-h-11 w-full rounded-tabs border border-cl bg-card px-3 text-base";
  switch (f.key) {
    case "date":
      return (
        <div>{label}
          <DateField value={{ year: v.year || null, month: v.month || null, day: v.day || null }}
            onChange={(w) => { set("year", w.year ?? ""); set("month", w.month ?? ""); set("day", w.day ?? ""); }} />
        </div>
      );
    case "rating":
      return <RatingInput label={f.label} value={v.rating} onChange={(n) => set("rating", n)} />;
    case "visibility":
      return (
        <label className="flex min-h-11 items-center justify-between text-sm text-mut">
          Private, only you see this log
          <input type="checkbox" className="size-5 accent-[var(--acc)]" checked={v.private} onChange={(e) => set("private", e.target.checked)} />
        </label>
      );
    case "mode":
      return (
        <div className="flex rounded-tabs bg-segb p-1" role="radiogroup" aria-label={f.label}>
          {(f.options as string[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={v.mode === m} onClick={() => set("mode", m)}
              className={`min-h-10 flex-1 rounded-[11px] text-[15px] font-medium ${v.mode === m ? "bg-sel shadow-sm" : "text-mut"}`}>
              {MODE_LABEL[m] ?? m}
            </button>
          ))}
        </div>
      );
    case "series": case "stand": case "venue": case "generation": case "version": {
      const key = f.key as "series" | "stand" | "venue" | "generation" | "version";
      return <ChoicePick label={f.label} field={f.key} entityId={entityId} choices={f.choices} shared={f.shared} own={f.own} checked={f.checked} isPrivate={v.private} start={start && !isFilled(v, f.key)} value={v[key]} onChange={(c) => set(key, c)} />;
    }
    case "saw":
      return (
        <div role="group" aria-label={f.label}>{label}
          <div className="flex flex-wrap gap-2">
            {f.choices.map(({ name }) => {
              const on = v.saw.includes(name);
              return (
                <button key={name} type="button" aria-pressed={on} onClick={() => set("saw", f.choices.some((c) => c.name === WATCHED) ? [name] : on ? v.saw.filter((x) => x !== name) : [...v.saw, name])}
                  className={`tap-tall inline-flex min-h-10 items-center rounded-full border px-3.5 text-[15px] font-medium ${on ? "border-acc bg-tint text-tk" : "border-cl bg-card text-ink"}`}>{sawText(name)}</button>
              );
            })}
          </div>
        </div>
      );
    case "acts":
      return <ActsPick label={f.label} value={v.acts} onChange={(all) => set("acts", all)} />;
    // A few short answers: all in sight (Alex, 30 Dec 2026).
    case "division":
      return (
        <div role="group" aria-label={f.label}>{label}
          <div className="flex flex-wrap gap-2">
            {(f.options as string[]).map((o) => (
              <button key={o} type="button" aria-pressed={v.division === o} onClick={() => set("division", v.division === o ? "" : o)}
                className={`tap-tall inline-flex min-h-10 items-center rounded-full border px-3 text-[15px] font-medium ${v.division === o ? "border-acc bg-tint text-tk" : "border-cl bg-card text-ink"}`}>{o}</button>
            ))}
          </div>
        </div>
      );
    case "flight": case "cabin": {
      const key = f.key as "flight" | "cabin";
      return (
        <div>{label}
          <select className={input} value={v[key]} onChange={(e) => set(key, e.target.value)}>
            <option value="">Pick one</option>
            {(f.options as string[]).map((o) => <option key={o}>{o}</option>)}
          </select>
        </div>
      );
    }
    case "lap_time": case "finish_time": {
      const key = f.key as "lap_time" | "finish_time";
      return <TimeField kind={key === "lap_time" ? "lap" : "finish"} label={f.label} value={v[key]} long={f.long} start={start && !v[key]} onChange={(t) => set(key, t)} />;
    }
    case "price":
      return (
        <div>{label}
          <div className="flex gap-2">
            <input className={input} inputMode="decimal" autoComplete="off" aria-label={f.label} aria-describedby={`price-${entityId}`} value={v.price} placeholder="0.00" onChange={(e) => { set("price", e.target.value); }} />
            <select aria-label="Currency" className={`${input} max-w-28`} value={v.currency} onChange={(e) => set("currency", e.target.value)}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <span id={`price-${entityId}`} className="mt-1 block text-[13px] text-mut">Only you see what you paid</span>
        </div>
      );
    case "progress":
      return (
        <div>{label}
          <div className="flex items-center gap-2">
            <input type="number" min={0} inputMode="numeric" aria-label="Done" className={input} value={v.progressDone} onChange={(e) => set("progressDone", e.target.value ? Number(e.target.value) : "")} />
            <span className="text-mut">of</span>
            <input type="number" min={0} inputMode="numeric" aria-label="Total" className={input} value={v.progressTotal} onChange={(e) => set("progressTotal", e.target.value ? Number(e.target.value) : "")} />
          </div>
        </div>
      );
    case "companions":
      return <div>{label}<input className={input} value={v.companions} placeholder="Names, separated by commas" onChange={(e) => set("companions", e.target.value)} /></div>;
    case "note": case "best_dish":
      return <div>{label}<input className={input} value={v[f.key]} onChange={(e) => set(f.key as "note", e.target.value)} /></div>;
    default:
      return null;
  }
}
