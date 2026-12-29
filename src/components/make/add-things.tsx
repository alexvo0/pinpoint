"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FileArrowUp, MagnifyingGlass, MapPin, Plus, X } from "@phosphor-icons/react";
import { knownArtists, knownTitles, takeArtist, takeTitle } from "@/app/log-actions";
import { findThings, matchNames, matchVenues, thingsOn } from "@/app/own-list-actions";
import { category, categoryNames, countWord } from "@/lib/categories";
import { autoPick, candidates, fitOf, kindLook, knownPlaces, MAX_NAMES, pickVenue, sortOf, sourceName, splitNames, TITLES, type Found, type KnownPlace, type NameMatch, type OwnResult, type Pick, type Place, type Source, type SourceThing } from "@/lib/own-lists";
import { togetherByName, type FileRow } from "@/lib/bring-in";
import { BringIn } from "@/components/make/bring-in";
import { PlaceSearch } from "@/components/make/place-search";
import { plainWords } from "@/lib/place-files";
import { CategoryTile } from "@/components/icon";
import { showToast } from "@/components/toast";
import { Flag } from "@/components/flag";

/** Runs `load` a moment after `key` stops changing, and drops answers that come back too late. */
function useLookup<T>(key: string, load: () => Promise<OwnResult<T>>): { value: T | null; error: string | null; busy: boolean } {
  const [got, setGot] = useState<{ key: string; value: T | null; error: string | null }>({ key: "", value: null, error: null });
  const fn = useRef(load);
  useEffect(() => { fn.current = load; });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const done = (value: T | null, error: string | null) => { if (live) setGot({ key, value, error }); };
    const t = setTimeout(() => fn.current().then((r) => (r.ok ? done(r.data, null) : done(null, r.error)), () => done(null, "No connection. Try again.")), 250);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  const now = key !== "" && got.key === key;
  return { value: now ? got.value : null, error: now ? got.error : null, busy: key !== "" && !now };
}

/** `inside`: the space around it is there already. `bare`: only the name, because what is filled in stands below it. */
export const Line = ({ p, inside, bare }: { p: Found; inside?: boolean; bare?: boolean }) => (
  <span className={inside ? "block" : "min-w-0 flex-1 py-2"}>
    <span className="line-clamp-2 font-medium">{p.name}</span>
    {!bare && <span className="flex items-center gap-1.5 text-sm text-mut">{p.country && p.type !== "country" && <Flag code={p.country} size={16} />}{category(p.type).label}</span>}
  </span>
);
const regions = new Intl.DisplayNames("en", { type: "region", fallback: "code" });
const countryName = (code: string) => { try { return regions.of(code) ?? code; } catch { return code; } };
const row = "flex min-h-14 w-full items-center gap-3 px-4 text-left";

/**
 * One field to add things with: type a name and tap what it finds, or paste many names, one per line.
 * With `from` it offers the things on that list, until they tap it away (`onLeave`).
 * `has` says what is on the list already; `onPaste` tells when pasted names still wait to be added.
 */
export function AddThings({ has, onAdd, onPaste, onTyping, pending = false, from = null, onLeave, hint, list, kind = null, stay = false, one = false, sends = false, onBring, onBrought }: { /** All lines of the spreadsheet are on it. */ onBrought?: () => void; /** Lines of a spreadsheet, at most 500 at a time, with what they did. Says what went wrong. Without it they are looked up and added like pasted names. */ onBring?: (picks: Pick[]) => Promise<string | null>; /** It goes to the maker as an idea, so it is sent and not added. */ sends?: boolean; /** Looking for one thing: no pasting and no files. */ one?: boolean; /** What is on the list: that is looked for first. */ kind?: string | null; /** What you added stays on screen with your words, for the next one. */ stay?: boolean; /** Words are in the field. */ onTyping?: (typing: boolean) => void; /** The name of the list: "Yoga in Amsterdam" says where to look. */ list?: string; /** What the field says before you type. */ hint?: string; has: (p: Pick) => boolean; onAdd: (picks: Pick[]) => void; onPaste?: (waiting: boolean) => void; pending?: boolean; from?: Source | null; onLeave?: () => void }) {
  const [text, setBare] = useState("");
  // Rows from a file wait below the field, like pasted names do.
  const [file, setFile] = useState<FileRow[] | null>(null);
  const [bring, setBring] = useState(false);
  const setText = (t: string) => { setBare(t); setFile(null); onPaste?.(t.trim().includes("\n")); onTyping?.(t.trim().length > 1); };
  const many = text.trim().includes("\n");
  const term = !many && text.trim().length >= 2 ? text.trim() : "";
  const add = (picks: Pick[]) => { onAdd(picks); setText(""); };
  const bringRows = async (rows: FileRow[], say: (done: number) => void, called: string): Promise<string | null> => {
    // Without a name yet, the file says what it is: musicals.xlsx.
    const things = togetherByName(rows), about = list?.trim() || called;
    for (let i = 0; i < things.length; i += MAX_NAMES) {
      say(i);
      const part = things.slice(i, i + MAX_NAMES), key = (v: { name: string; city?: string }) => `${v.name}|${v.city ?? ""}`;
      const where = [...new Map(part.flatMap((t) => t.done.flatMap((d) => (d.venue ? [[key(d.venue), d.venue] as const] : [])))).values()];
      const [r, venues] = await Promise.all([
        matchNames(part.map((t) => t.name), about).catch(() => ({ ok: false as const, error: "No connection. Try again." })),
        where.length ? matchVenues(where).catch(() => []) : [],
      ]);
      // A theatre we don't know stays the words of the file.
      const at = new Map(venues.flatMap((v) => { const hit = pickVenue(v); return hit ? [[key(v), { name: hit.name, ...(hit.city && { city: hit.city }), id: hit.id }] as const] : []; }));
      if (!r.ok) return r.error;
      const fit = fitOf(r.data.rows, sortOf(about, kind, categoryNames()), r.data.country), found = new Map(r.data.rows.map((m) => [m.name, m]));
      const error = await onBring!(part.map((t): Pick => {
        const m = found.get(t.name), sure = m ? autoPick(m, fit) : "new", thing = [...(m?.exact ?? []), ...(m?.like ?? [])].find((x) => x.id === sure);
        const visits = t.done.map((d) => ({ entityId: thing?.id ?? "", status: "logged" as const, year: d.day?.year, month: d.day?.month, day: d.day?.day, rating: d.rating,
          ...(d.with.length && { companions: d.with }), ...(d.venue && { fields: { venue: at.get(key(d.venue)) ?? d.venue } }) }));
        const more = { note: t.note, ...(visits.length && { visits }) };
        if (thing) return { ...thing, ...more };
        return { name: t.name, place: t.place as Place | undefined, address: t.address, ...more, ...(!sure && m && { which: true, options: candidates(m, fit) }) };
      }));
      if (error) return error;
    }
    showToast({ title: `${things.length.toLocaleString("en")} brought in` });
    onBrought?.();
    return null;
  };
  return (
    <div>
      {from && (
        <p className="mb-2 flex min-h-11 items-center gap-2 text-sm text-mut">
          <span className="min-w-0 flex-1 truncate">Choosing from <b className="font-semibold text-ink">{sourceName({ name: from.name, part: from.part?.name ?? null, fact: from.fact })}</b></span>
          <button type="button" onClick={onLeave} className="-mr-2 min-h-11 shrink-0 px-2 font-medium text-acc">Add anything</button>
        </p>
      )}
      <label className={`flex min-h-12 items-start gap-2 ${many ? "rounded-card" : "rounded-full"} border border-edge bg-pill px-3.5 text-mut focus-within:border-acc`}>
        <MagnifyingGlass size={20} aria-hidden className="mt-3.5 shrink-0" />
        <textarea value={text} onChange={(e) => setText(one ? e.target.value.replace(/\n/g, " ") : e.target.value)} rows={many ? 6 : 1} placeholder={from ? "Search these" : one ? "Search" : hint ?? "Add anything, or paste names"} aria-label="Add things to the list: type a name, or paste names, one per line"
          autoComplete="off" enterKeyHint="search"
          className="min-w-0 flex-1 resize-none bg-transparent py-3 text-base text-ink outline-none placeholder:text-mut focus-visible:outline-none" />
        {text && <button type="button" onClick={() => setText("")} aria-label="Clear" className="-mr-2.5 inline-flex size-11 shrink-0 items-center justify-center"><X size={16} aria-hidden /></button>}
        {!text && !one && <button type="button" onClick={() => setBring(true)} aria-label="Bring in a spreadsheet or other file" title="Bring in a file" className="-mr-2.5 inline-flex size-11 shrink-0 items-center justify-center text-acc"><FileArrowUp size={21} aria-hidden /></button>}
      </label>
      {from && !many && !file && <FromList from={from} term={term} has={has} add={onAdd} pending={pending} />}
      {term && !from && <Hits key="one" term={term} has={has} add={stay ? onAdd : add} onAdd={onAdd} pending={pending} list={list} kind={kind} sends={sends} />}
      {many && !file && <Pasted key="many" list={list} kind={kind} rows={splitNames(text).map((name) => ({ name }))} has={has} add={add} pending={pending} />}
      {file && <Pasted key="file" list={list} kind={kind} rows={file} has={has} add={add} pending={pending} cancel={() => setText("")} />}
      {bring && <BringIn word={(file) => { const sort = sortOf(list?.trim() || file, kind, categoryNames()); return sort === "places" ? "visited" : countWord(sort?.[0]); }} onClose={() => setBring(false)} onSheet={onBring && bringRows} onRows={(rows) => { setText(""); setFile(rows); setBring(false); onPaste?.(true); onTyping?.(true); }} />}
    </div>
  );
}

/** Only known by name so far: it becomes a thing of ours when somebody adds it. */
type Known = { qid: number; name: string; type: string; about: string | null };
const sameName = (a: string, b: string) => plainWords(a) === plainWords(b);

function Hits({ term, has, add, onAdd, pending, list = "", kind, sends }: { sends: boolean; list?: string; kind: string | null; term: string; has: (p: Pick) => boolean; add: (p: Pick[]) => void; /** Adds and leaves the search open, for several in a row. */ onAdd: (p: Pick[]) => void; pending: boolean }) {
  const { value, error, busy } = useLookup<Found[]>(term, () => findThings(term, list, kind));
  const hits = value ?? [];
  const near = useLookup<KnownPlace[]>(term, () => knownPlaces(term, list).then((data) => ({ ok: true, data })));
  // Artists and titles we only know by name. Not on a list of something else.
  const open = !kind || kind === "other", title = !!kind && TITLES.includes(kind);
  const names = useLookup<{ artists: Known[]; titles: Known[] }>(open || kind === "artist" || title ? term : "", async () => {
    const [artists, titles] = await Promise.all([open || kind === "artist" ? knownArtists(term) : [], open || title ? knownTitles(term, title ? kind : null) : []]);
    return { ok: true, data: { artists: artists.map((a) => ({ ...a, type: "artist" })), titles } };
  });
  const byName = near.value?.length && open ? [] : [{ label: "Artists", rows: names.value?.artists ?? [] }, { label: "Films, books and games", rows: names.value?.titles ?? [] }]
    // On a list of everything both show, a few of each.
    .map((g) => (open ? { ...g, rows: g.rows.slice(0, 4) } : g)).filter((g) => g.rows.length);
  const [taking, setTaking] = useState(false), [took, setTook] = useState<number[]>([]);
  const take = async (a: Known) => {
    setTaking(true);
    const id = await (a.type === "artist" ? takeArtist(a.qid, a.name) : takeTitle(a.qid, a.name)).catch(() => null);
    setTaking(false);
    if (id) setTook((all) => [...all, a.qid]);
    onAdd([id ? { id, name: a.name, type: a.type, country: null } : { name: a.name }]);
  };
  // What is a thing of ours already stands above.
  const places = (near.value ?? []).filter((p) => !hits.some((h) => sameName(h.name, p.name) && (!h.country || h.country === p.place.country)));
  // In another country than the city this list is about: below the places there.
  const close = places.length ? hits.filter((h) => !h.far) : hits;
  // Ours come first, but a long row of them never hides the places.
  const first = places.length && close.length > 5 ? close.slice(0, 4) : close, rest = hits.filter((h) => !first.includes(h));
  const fresh: Pick = { name: term };
  const [far, setFar] = useState(false);
  if (far) return <PlaceSearch start={term} pending={pending} onBack={() => setFar(false)} onPick={(name, place, type) => add([{ name, place, type }])} onPlain={(name) => add([{ name }])} />;
  const mark = (on: boolean) => (on ? <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-tk"><Check size={16} weight="bold" aria-hidden />{sends ? "Sent" : "Added"}</span> : <Plus size={18} weight="bold" className="shrink-0 text-tk" aria-hidden />);
  const ours = (h: Found) => (
    <li key={h.id} className="border-b border-line last:border-b-0">
      <button type="button" disabled={has(h) || pending} onClick={() => add([h])} className={`${row} hover:bg-bg`}><CategoryTile categoryKey={h.type} size={32} /><Line p={h} />{mark(has(h))}</button>
    </li>
  );
  return (
    <ul aria-busy={busy} className="mt-2 max-h-[52vh] overflow-y-auto rounded-card border border-edge bg-card">
      {first.map(ours)}
      {byName.flatMap(({ label, rows }) => rows.filter((a) => !took.includes(a.qid)).map((a, i) => (
        <li key={`${a.type} ${a.qid}`} className="border-b border-line last:border-b-0">
          {i === 0 && !title && <p className="px-4 pb-1 pt-3 text-sm font-medium text-mut">{label}</p>}
          <button type="button" disabled={taking || pending} onClick={() => take(a)} className={`${row} hover:bg-bg`}>
            <CategoryTile categoryKey={a.type} size={32} />
            <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{a.name}</span>{a.about && <span className="block truncate text-sm text-mut">{a.about}</span>}</span>
            <Plus size={18} weight="bold" className="shrink-0 text-tk" aria-hidden />
          </button>
        </li>
      )))}
      {places.map(({ kind, line, ...p }, i) => {
        const on = has(p);
        return (
          <li key={`${p.name} ${p.place.lat} ${p.place.lng}`} className="border-b border-line last:border-b-0">
            {i === 0 && <p className="px-4 pb-1 pt-3 text-sm font-medium text-mut">Places</p>}
            <button type="button" disabled={on || pending} onClick={() => onAdd([p])} className={`${row} hover:bg-bg`}>
              <CategoryTile categoryKey={p.type ?? "other"} look={kindLook(p.type ?? "other", kind)} size={32} />
              <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{p.name}</span>
                <span className="block truncate text-sm text-mut"><span className="text-ink">{kind[0].toUpperCase() + kind.slice(1)}</span> · {line}</span></span>
              {mark(on)}
            </button>
          </li>
        );
      })}
      {rest.map(ours)}
      {(busy || error) && <li className={`${row} text-sm text-mut`} role="status">{error ?? "Looking"}</li>}
      {!busy && !error && (
        <li className="flex border-b border-line last:border-b-0">
          <button type="button" disabled={has(fresh) || pending} onClick={() => add([fresh])} className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2.5 px-4 py-2 text-left text-[15px] font-medium hover:bg-bg">
            {has(fresh) ? <Check size={16} weight="bold" className="shrink-0 text-tk" aria-hidden /> : <Plus size={16} weight="bold" className="shrink-0 text-tk" aria-hidden />}<span className="min-w-0 [overflow-wrap:anywhere]">{has(fresh) ? sends ? `“${term}” is sent` : `“${term}” is on it` : `Add “${term}” as it is`}</span>
          </button>
          <button type="button" disabled={pending} onClick={() => setFar(true)} aria-label={`Find ${term} on the map`} className="flex min-h-[52px] shrink-0 items-center gap-1.5 border-l border-line px-4 text-[15px] font-medium hover:bg-bg"><MapPin size={17} weight="bold" className="text-tk" aria-hidden />Map</button>
        </li>
      )}
      {places.length > 0 && <li className="px-4 py-2.5 text-xs text-mut">Places from <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer" className="underline">Overture Maps</a></li>}
    </ul>
  );
}

/** What is on the list they choose from, their own ticks first. It stays open, so a tap adds one and the next is there. */
function FromList({ from, term, has, add, pending }: { from: Source; term: string; has: (p: Pick) => boolean; add: (p: Pick[]) => void; pending: boolean }) {
  const { value, error, busy } = useLookup<{ found: number; rows: SourceThing[] }>(`${from.list} ${from.part?.id ?? ""} ${from.fact ?? ""} ${term}`, () => thingsOn(from, term));
  // What was there stays until the next answer, so the page doesn't jump.
  const [last, setLast] = useState(value);
  if (value && value !== last) setLast(value);
  const rows = (value ?? last)?.rows ?? [], found = (value ?? last)?.found ?? 0;
  // The words whose finds were all added: only the first of them are on screen.
  const [added, setAdded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false), [failed, setFailed] = useState(false);
  const every = async () => {
    setAdding(true); setFailed(false);
    const r = await thingsOn(from, term, true).catch(() => null);
    setAdding(false);
    if (!r?.ok) return setFailed(true);
    add(r.data.rows.map(({ id, name, type, country }) => ({ id, name, type, country }))); setAdded(term);
  };
  return (
    <>
    {from.some && !busy && !error && found > 1 && found <= MAX_NAMES && !(rows.every(has) && (found === rows.length || added === term)) && (
      <button type="button" disabled={adding || pending} onClick={every} className="mt-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium text-acc disabled:opacity-50">
        <Plus size={16} weight="bold" aria-hidden />{adding ? "Adding" : failed ? "That didn\u2019t work. Try again" : `Add all ${found.toLocaleString("en")}`}</button>
    )}
    <ul aria-busy={busy} aria-label={`Things on ${from.name}`} className="mt-2 max-h-[44vh] overflow-y-auto rounded-card border border-edge bg-card">
      {rows.map(({ done, place, ...p }) => {
        const on = has(p);
        return (
          <li key={p.id} className="border-b border-line last:border-b-0">
            <button type="button" disabled={on || pending} onClick={() => add([p])} className={`${row} hover:bg-bg`}>
              <CategoryTile categoryKey={p.type} size={32} />
              <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{p.name}</span>
                <span className="flex items-center gap-1.5 text-sm text-mut">{p.country && p.type !== "country" && <Flag code={p.country} size={16} />}
                  <span className="truncate">{[place, done && countWord(p.type)].filter(Boolean).join(", ")}</span></span></span>
              {on ? <Check size={18} weight="bold" className="shrink-0 text-mut" aria-label="On the list" /> : <Plus size={18} weight="bold" className="shrink-0 text-tk" aria-hidden />}
            </button>
          </li>
        );
      })}
      {error ? <li className={`${row} text-sm text-mut`} role="status">{error}</li>
        : !rows.length ? <li className={`${row} text-sm text-mut`} role="status">{busy ? "Looking" : "Nothing on this list has that name"}</li>
        : found > rows.length && <li className={`${row} text-sm text-mut`}>{(found - rows.length).toLocaleString("en")} more. Search to find them</li>}
    </ul>
    </>
  );
}

/** Each pasted name, or line of a file. One that fits the list is a thing of ours, one that could be several things asks for a
 *  choice, and the rest are the words somebody typed (Alex, 28 Dec 2026). */
function Pasted({ list = "", kind, rows: all, has, add, pending, cancel }: { kind: string | null; rows: FileRow[]; list?: string; cancel?: () => void; has: (p: Pick) => boolean; add: (p: Pick[]) => void; pending: boolean }) {
  const names = [...new Set(all.map((r) => r.name))].slice(0, MAX_NAMES), total = new Set(all.map((r) => r.name)).size;
  const extra = new Map(all.toReversed().map((r) => [r.name, r]));
  const { value, error, busy } = useLookup<{ rows: NameMatch[]; country: string | null }>(names.join("\n"), () => matchNames(names, list));
  const [picked, setPicked] = useState<Record<string, string>>({});
  const rows = value?.rows ?? [];
  const fit = fitOf(rows, sortOf(list, kind, categoryNames()), value?.country ?? null);
  const choice = (m: NameMatch) => picked[m.name] ?? autoPick(m, fit);
  const open = rows.filter((m) => !choice(m)).length;
  const picks = rows.flatMap((m): Pick[] => {
    const c = choice(m);
    if (c === "skip") return [];
    const { note, place } = extra.get(m.name) ?? {};
    // Not chosen: it goes on the list as it was typed, and the list asks later (Alex, 26 Dec 2026).
    if (!c) return [{ name: m.name, note, place: place as Place | undefined, which: true, options: candidates(m, fit) }];
    return c === "new" ? [{ name: m.name, note, place: place as Place | undefined }] : (m.exact ?? m.like ?? []).filter((x) => x.id === c).map((x) => ({ ...x, note }));
  });
  const fresh = picks.filter((p) => !has(p));
  const found = rows.length - open - rows.filter((m) => ["new", "skip"].includes(choice(m) ?? "")).length;
  return (
    <div aria-busy={busy} className="mt-2 overflow-hidden rounded-card border border-edge bg-card">
      <p className="px-4 py-3 text-sm font-medium text-mut" role="status">
        {error ?? (busy ? `Looking up ${names.length} names` : [found ? `${found} found` : `${rows.length} ${rows.length === 1 ? "name" : "names"}`, open ? `${open} to choose, now or later` : ""].filter(Boolean).join(", "))}
        {total > MAX_NAMES && `. These are the first ${MAX_NAMES}; bring in the rest after`}
      </p>
      <ul className="max-h-[46vh] overflow-y-auto border-t border-line">
        {rows.map((m) => {
          const options = candidates(m, fit), c = choice(m), auto = autoPick(m, fit);
          const sure = auto && auto !== "new" ? options.find((o) => o.id === auto) : null;
          return (
            <li key={m.name} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-1.5 last:border-b-0">
              {sure ? <><CategoryTile categoryKey={sure.type} size={32} /><Line p={sure} /></> : <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{m.name}</span>}
              {!sure && (options.length ? (
                <select aria-label={`What is ${m.name}?`} value={c ?? ""} onChange={(e) => setPicked((p) => ({ ...p, [m.name]: e.target.value }))}
                  className={`min-h-11 max-w-[60%] rounded-tile border bg-card px-2 text-base ${c ? "border-cl" : "border-acc"}`}>
                  <option value="">Which one?</option>
                  {options.map((o) => <option key={o.id} value={o.id}>{o.name}, {category(o.type).label.toLowerCase()}{o.country && o.type !== "country" ? ` in ${countryName(o.country)}` : ""}</option>)}
                  <option value="new">My own words</option>
                  <option value="skip">Leave out</option>
                </select>
              ) : extra.get(m.name)?.place && <MapPin size={15} role="img" aria-label="With a place" className="text-mut" />)}
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2 border-t border-line p-3">
        {cancel && <button type="button" onClick={cancel} className="min-h-12 rounded-button bg-segb px-5 font-medium">Cancel</button>}
        <button type="button" disabled={busy || pending || !fresh.length} onClick={() => add(fresh)} className="btn min-w-0 flex-1 px-5 disabled:opacity-50">
          Add {fresh.length || ""}
        </button>
      </div>
    </div>
  );
}
