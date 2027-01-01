"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CaretDown, NotePencil } from "@phosphor-icons/react";
import { logForm, logPeople, type LogFormData, type LogThing } from "@/app/log-actions";
import { chip } from "@/components/chip";
import { DatePick, sameWhen, today, type When } from "@/components/date-pick";
import { askedNow, FIELD_ICON, isFilled, LogField, toInput, valuesOf, type LogValues } from "@/components/log-fields";
import { RatingInput } from "@/components/rating";
import { showToast } from "@/components/toast";
import type { EntityLog, FieldDef } from "@/lib/data";
import type { LogInput } from "@/lib/log-input";
import { logDate } from "@/lib/log-lines";
import { timeKind } from "@/lib/times";
import { addPhotos } from "@/lib/own-photos";
import type { Details, QuickLog as Saver } from "@/lib/quick-log";

/** Read while somebody types: these wait for a pause. */
const TYPED = new Set<keyof LogValues>(["note", "best_dish", "price", "lap_time", "finish_time", "progressDone", "progressTotal", "companions"]);
/** Their answers can belong to the thing itself (its stands), which the row doesn't know yet. */
const PICKED = new Set(["series", "stand", "venue", "generation", "version"]);
const ORDER = ["photos", "companions", "", "note", "visibility"];
const place = (key: string) => { const i = ORDER.indexOf(key); return i < 0 ? 2 : i; };
/** One line of buttons that slides sideways, to the edge of the panel. */
export const LINE = "-mr-5 flex gap-2 overflow-x-auto py-1 pr-5 [scrollbar-width:none]";

/** What the details of one thing ask, from a plain address: an action would wait until the page is drawn again. */
export const formOf = (id: string): Promise<LogFormData | null> =>
  fetch("/details", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).then((r) => (r.ok ? r.json() as Promise<LogFormData> : null));
/** Where the venue is what people come to fill in: a concert, a musical and a play. Of a show we often know the theatres. */
const VENUE_FIRST = new Set(["artist", "musical", "play", "opera"]);

/** What changed between two forms, as the server takes it. A field that was emptied is null. */
function difference(was: LogInput, now: LogInput): Details {
  const out: Record<string, unknown> = {}, { fields: a = {}, ...x } = was, { fields: b = {}, ...y } = now;
  const other = (p: unknown, q: unknown) => JSON.stringify(p ?? null) !== JSON.stringify(q ?? null);
  for (const k of Object.keys(y) as (keyof typeof y)[]) if (other(x[k], y[k])) out[k] = y[k] ?? null;
  // A date is one answer.
  if ("year" in out || "month" in out || "day" in out) Object.assign(out, { year: y.year ?? null, month: y.month ?? null, day: y.day ?? null });
  const fields = Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => other(a[k], b[k])).map((k) => [k, b[k] ?? null]));
  return { ...out, ...(Object.keys(fields).length && { fields }) } as Details;
}

/**
 * Right after a tick (Alex, 26 Dec 2026): Today and Other date on one line, the stars where they make sense, and one row of
 * icons for everything else, of which one is open at a time. All of it saves by itself.
 */
export function QuickLog({ t, saver, had, last = null, fresh = false, flat = false, onDate, onFilled, onPhotos }: {
  t: Pick<LogThing, "id" | "fields"> & { type?: string | null; /** Its answers to pick from are in there already. */ whole?: boolean }; saver: Saver; /** What was filled in before. */ had?: { log: EntityLog; photos: number }; /** The date picked for the thing before this one. */ last?: When | null;
  /** Another visit: nothing is logged before there is a date. */ fresh?: boolean; /** Not below a row with an icon. */ flat?: boolean;
  onDate?: (w: When) => void; /** What was filled in just now; nothing in it for a photo. */ onFilled?: (more: Details) => void; onPhotos?: (n: number) => void;
}) {
  const router = useRouter();
  const [fields, setFields] = useState(t.fields), [currency, setCurrency] = useState("EUR");
  const [v, setV] = useState(() => valuesOf(had?.log, t.fields, "EUR"));
  // The time of a run, a lap and the venue of a concert or show are what people come to fill in, so that question is there at once (Alex, 30 and 31 Dec 2026).
  const [open, setOpen] = useState<string | null>(() => askedNow(fields, v).find((f) => !!timeKind(f.key) || (VENUE_FIRST.has(t.type ?? "") && f.key === "venue" && !isFilled(v, f.key)))?.key ?? null), [picking, setPicking] = useState(false);
  const [state, setState] = useState<"" | "failed" | "price">("");
  const [people, setPeople] = useState<string[] | null>(null), [photos, setPhotos] = useState(had?.photos ?? 0), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null);
  const files = useRef<HTMLInputElement>(null), [asks, setAsks] = useState(0);
  // Open by itself: the theatres of a show, and whether a race can take ten hours, follow a moment later, while somebody may be typing already.
  const [late] = useState(() => !t.whole && (open === "finish_time" || (open === "venue" && t.type !== "artist")));
  useEffect(() => {
    if (!late) return;
    let gone = false;
    void formOf(t.id).then((x) => { if (!gone && x) setFields(x.fields); }).catch(() => {});
    return () => { gone = true; };
  }, [late, t.id]);

  // What is filled in goes at once; words after a pause, or when this goes away.
  const seen = useRef(v), sent = useRef(v), timer = useRef<ReturnType<typeof setTimeout>>(undefined), closed = useRef(false);
  const push = () => {
    clearTimeout(timer.current);
    const now = toInput(t.id, seen.current), was = toInput(t.id, sent.current);
    if (!now || !was) { setState("price"); return; }
    const more = difference(was, now);
    if (!Object.keys(more).length) return;
    sent.current = seen.current;
    onFilled?.(more);
    const said = (ok: boolean) => { if (!closed.current) setState(ok ? "" : "failed"); else if (!ok) showToast({ title: "Couldn\u2019t save that", line: "Check your connection and try again" }); };
    void saver.save(more).then(said, () => said(false));
  };
  const change = (to: LogValues, wait: boolean) => {
    seen.current = to; setV(to);
    if (state === "price") setState("");
    clearTimeout(timer.current);
    if (wait) timer.current = setTimeout(push, 800); else push();
  };
  const set = <K extends keyof LogValues>(k: K, val: LogValues[K]) => change({ ...seen.current, [k]: val }, TYPED.has(k));
  const flush = useRef(push);
  useEffect(() => { flush.current = push; });
  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") flush.current(); };
    closed.current = false;
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); closed.current = true; flush.current(); };
  }, []);

  const when: When | null = v.year === "" ? null : { year: v.year, month: v.month || null, day: v.day || null };
  const now = today(), isToday = sameWhen(when, now);
  const date = (w: When) => {
    const off = sameWhen(w, when);
    change({ ...seen.current, year: off ? "" : w.year ?? "", month: off ? "" : w.month ?? "", day: off ? "" : w.day ?? "" }, false);
    if (!off && !sameWhen(w, now)) onDate?.(w);
  };

  // The cursor goes to what was just asked for.
  const answer = useRef<HTMLDivElement>(null);
  const tapped = useRef(false);
  // By itself a search opens only with a keyboard at hand: on a phone its field stands there, and one tap brings the keyboard.
  const [search, setSearch] = useState(() => !!open && matchMedia("(pointer: fine)").matches);
  useEffect(() => { if (open && tapped.current && !PICKED.has(open)) (answer.current?.querySelector<HTMLElement>("[data-first]") ?? answer.current?.querySelector("input"))?.focus(); }, [open]);

  const rating = fields.find((f) => f.key === "rating");
  // Photo and people first and private last, for every category; what only some ask stands in between.
  const venue = fields.some((f) => f.key === "saw");
  const row = askedNow(fields, v).filter((f) => !["date", "status", "rating", "saw", "division"].includes(f.key) && !(venue && f.key === "acts")).sort((a, b) => place(a.key) - place(b.key));
  const division = askedNow(fields, v).find((f) => f.key === "division");
  const asked = row.find((f) => f.key === open);
  const tap = (f: FieldDef) => {
    if (f.key === "photos") { setSaid(null); files.current?.click(); return; }
    if (f.key === "visibility") { set("private", !v.private); return; }
    if (open !== f.key && f.key === "companions" && !people) void logPeople().then(setPeople, () => setPeople([]));
    // What this thing has to pick from, and what people pay with there.
    if (open !== f.key && (PICKED.has(f.key) || f.key === "price") && fields === t.fields) {
      void logForm(t.id).then((x) => {
        if (!x) return;
        setFields(x.fields); setCurrency(x.currency); setAsks((n) => n + 1);
        if (!seen.current.price) { seen.current = { ...seen.current, currency: x.currency }; sent.current = { ...sent.current, currency: x.currency }; setV(seen.current); }
      }).catch(() => {});
    }
    tapped.current = true; setSearch(true);
    setOpen(open === f.key ? null : f.key);
  };
  const addFiles = async (some: File[]) => {
    if (!some.length) return;
    setBusy(true); setSaid(null); onFilled?.({});
    const to = await saver.photosTo().catch(() => null);
    if (!to) setSaid("Photos need a connection. Try again once you\u2019re online.");
    else {
      const { added, error } = await addPhotos(to, some, photos).catch(() => ({ added: 0, error: "The photos could not be added." }));
      setPhotos(photos + added); setSaid(error);
      if (added) { onPhotos?.(photos + added); router.refresh(); }
    }
    setBusy(false);
  };

  return (
    <div className={flat ? "px-4 pb-4" : "pb-3 pl-[50px] pr-1"}>
      <div className={LINE}>
        <button type="button" aria-pressed={isToday} className={chip(isToday)} onClick={() => date(now)}>Today</button>
        {last && !when && <button type="button" className={chip(false)} onClick={() => date(last)}>{logDate(last)}</button>}
        <button type="button" aria-haspopup="dialog" className={chip(!!when && !isToday)} onClick={() => setPicking(true)}>
          {when && !isToday ? logDate(when) : "Other date"}<CaretDown size={12} weight="bold" aria-hidden />
        </button>
      </div>
      {picking && <DatePick from={when ?? last} onPick={(w) => { if (!sameWhen(w, when)) date(w); }} onClose={() => setPicking(false)} />}
      {!(fresh && !when) && (
        <>
          {/* A venue with several categories asks what they saw, and who once that was a concert (Alex, 26 Dec 2026). */}
          {venue && askedNow(fields, v).filter((f) => f.key === "saw" || f.key === "acts").sort((a) => (a.key === "saw" ? -1 : 1))
            .map((f) => <div key={f.key} className="mt-2"><LogField f={f} v={v} set={set} entityId={t.id} start={false} /></div>)}
          {rating && <div className="mt-1.5"><RatingInput alone label={rating.label} value={v.rating} onChange={(n) => set("rating", n)} /></div>}
          <div className={`${LINE} mt-1`}>
            {row.map((f) => {
              const I = FIELD_ICON[f.key] ?? NotePencil, has = f.key === "photos" ? photos > 0 : isFilled(v, f.key), many = f.key === "photos" && photos > 1, time = timeKind(f.key) && open !== f.key && has ? String(v[f.key as "lap_time"]) : null;
              return (
                <button key={f.key} type="button" title={f.label} disabled={f.key === "photos" && busy}
                  aria-label={f.key === "photos" ? (photos ? `Add photos, ${photos} added` : "Add photos") : f.key === "visibility" ? "Private, only you see this log" : f.label}
                  {...(f.key === "visibility" ? { "aria-pressed": v.private } : f.key === "photos" ? {} : { "aria-expanded": open === f.key })} onClick={() => tap(f)}
                  className={`tap-tall inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-full border ${many || time ? "px-3" : ""} ${open === f.key || has ? "border-acc bg-tint text-tk" : "border-cl text-mut"} ${f.key === "photos" && busy ? "animate-pulse" : ""}`}>
                  <I size={19} weight={has ? "fill" : "regular"} aria-hidden />{(many || time) && <span className="text-sm font-medium tabular-nums">{time ?? photos}</span>}
                </button>
              );
            })}
          </div>
          <input ref={files} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles([...e.target.files ?? []]); e.target.value = ""; }} />
          {division && <div className="mt-1.5"><LogField f={division} v={v} set={set} entityId={t.id} start={false} /></div>}
          {asked && (
            <div ref={answer} className="mt-1.5">
              {asked.key === "companions" ? <People known={people} value={v.companions} onChange={(names) => set("companions", names)} />
                : <LogField key={`${asked.key}${currency}${PICKED.has(asked.key) ? asks : ""}`} f={asked} v={v} set={set} entityId={t.id} start={search} />}
            </div>
          )}
        </>
      )}
      <div role="status">
        {busy && <Said>Adding your photos</Said>}
        {said && <Said>{said}</Said>}
        {state === "price" && <Said>That price is not a number.</Said>}
        {state === "failed" && (
          <Said>That didn&rsquo;t save. <button type="button" className="tap-tall font-medium text-acc" onClick={() => void saver.save({}).then((ok) => setState(ok ? "" : "failed"), () => {})}>Try again</button></Said>
        )}
      </div>
    </div>
  );
}
const Said = ({ children }: { children: ReactNode }) => <p className="pt-1.5 text-sm text-mut">{children}</p>;

/** Who was there, on one line: who they named before and their friends, and somebody else by name. */
function People({ known, value, onChange }: { known: string[] | null; value: string; onChange: (names: string) => void }) {
  const [typing, setTyping] = useState(false), [name, setName] = useState(""), [added, setAdded] = useState<string[]>([]);
  const on = value.split(",").map((n) => n.trim()).filter(Boolean);
  const all = [...added, ...(known ?? []).filter((n) => !added.includes(n))];
  const add = () => {
    const some = name.split(",").map((n) => n.trim()).filter((n) => n && !on.includes(n));
    setTyping(false); setName("");
    if (!some.length) return;
    setAdded([...added, ...some.filter((n) => !all.includes(n))]);
    onChange([...on, ...some].join(", "));
  };
  return (
    <div role="group" aria-label="With" className={LINE}>
      {typing ? (
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          aria-label="Name" placeholder="Name" enterKeyHint="done" autoComplete="off" maxLength={80} className="min-h-10 w-40 shrink-0 rounded-full border border-acc bg-card px-3.5 text-base outline-none" />
      ) : <button type="button" className={`${chip(false)} order-last`} onClick={() => setTyping(true)}>Someone else</button>}
      {all.map((n) => <button key={n} type="button" aria-pressed={on.includes(n)} className={chip(on.includes(n))} onClick={() => onChange((on.includes(n) ? on.filter((x) => x !== n) : [...on, n]).join(", "))}>{n}</button>)}
    </div>
  );
}
