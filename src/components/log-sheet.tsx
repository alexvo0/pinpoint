"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { CaretDown, CaretRight, Check, MagnifyingGlass, MapPin, NavigationArrow, NotePencil, Plus, X } from "@phosphor-icons/react";
import { wayDetails } from "@/app/actions";
import { logCities, logForm, logInList, logOwn, logThings, logKnown, knownTitles, type LogFormData, type LogList, type KnownTitle, type LogThing, type LogThings } from "@/app/log-actions";
import { findPlaces } from "@/app/near-actions";
import { addToOwnList, listsFor, makeList, removeFromOwnList } from "@/app/own-list-actions";
import type { When } from "@/components/date-pick";
import { branchOf, FitName } from "@/components/fit-name";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { LogForm } from "@/components/log-form";
import { Panel } from "@/components/panel";
import { chip, LINE, QuickLog as QuickLogLine } from "@/components/quick-log";
import { PlaceSearch } from "@/components/make/place-search";
import { LinkedBox } from "@/components/through";
import { category } from "@/lib/categories";
import type { EntityLog } from "@/lib/data";
import { isBare } from "@/lib/log-lines";
import { kindLook, knownPlaces, type KnownPlace, type Place } from "@/lib/own-lists";
import { plainWords } from "@/lib/place-files";
import { QuickLog } from "@/lib/quick-log";
import { venueLook } from "@/lib/venues";
import { distance, type Spot } from "@/lib/spot";
import { newKey, writeDown } from "@/lib/waiting";
import { spottedFields } from "@/lib/ways";

const NOTHING: LogThings = { here: null, mine: [], others: [], lists: [], own: [], close: false, near: null };
type City = { id: string; name: string };

/** The pop-up behind the plus: tick what is close by, or search for it. Opened from the bar (log-host.tsx), on every page. */
export function LogSheet({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState(""), [at, setAt] = useState<Spot | null>(null), [again, setAgain] = useState(0);
  const [city, setCity] = useState<City | null>(null), [cities, setCities] = useState(false), [list, setList] = useState<LogList | null>(null);
  /** The date picked for the last thing, as a button for the next. Gone when this closes. */
  const [last, setLast] = useState<When | null>(null);
  const [got, setGot] = useState<{ key: string; data: LogThings | null } | null>(null);
  const [looking, setLooking] = useState(false), [noSpot, setNoSpot] = useState(false);
  const find = q.trim().length >= 2 ? q.trim() : "", key = `${find}|${list?.id}|${city?.id}|${at?.lat},${at?.lng}|${again}`;

  useEffect(() => {
    let gone = false;
    const t = setTimeout(async () => {
      const data = await (list ? logInList({ id: list.id, part: list.part, way: list.way, type: list.type }, find).then((mine) => mine && { ...NOTHING, mine }) : logThings(find, at, city)).catch(() => null);
      if (!gone) setGot({ key, data });
    }, find ? 220 : 0);
    return () => { gone = true; clearTimeout(t); };
  }, [key, find, at, city, list]);

  // On a computer you type at once. On a phone the keyboard would cover what is close by, so it waits for a tap.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (window.matchMedia("(hover: hover) and (min-width: 1000px)").matches) field.current?.focus(); }, []);

  // About a hundred metres: enough to put what is near first. It goes along with the question and is not kept.
  const locate = useCallback((quiet: boolean) => {
    if (!("geolocation" in navigator)) { setNoSpot(true); return; }
    if (!quiet) setLooking(true);
    const round = (v: number) => Math.round(v * 1000) / 1000;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setLooking(false); setAt({ lat: round(coords.latitude), lng: round(coords.longitude) }); },
      () => { setLooking(false); if (!quiet) setNoSpot(true); }, { maximumAge: 120_000, timeout: 10_000 });
  }, []);
  // Somebody who allowed it before isn't asked again; everybody else only after a tap.
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" }).then((p) => { if (p.state === "granted") locate(true); }).catch(() => {});
  }, [locate]);

  // The keyboard of a phone lies over the page: keep the pop-up above it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const el = box.current, keys = window.innerHeight - vv.height - vv.offsetTop, up = keys > 120 && window.innerWidth < 1000;
      el?.style.setProperty("bottom", up ? `${keys + 8}px` : "");
      el?.style.setProperty("--room", up ? `${vv.height - 130}px` : "");
    };
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);

  // While the next answer is on its way the last one stays, a little faded.
  const data = got?.data, stale = got?.key !== key;
  const empty = !!data && !data.mine.length && !data.others.length && !data.lists.length;
  const locateButton = !find && !list && !city && !at && !noSpot && (
    <button type="button" disabled={looking} onClick={() => locate(false)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-acc disabled:opacity-60">
      <NavigationArrow size={15} weight="bold" aria-hidden />{looking ? "Looking" : "Use my location"}
    </button>
  );
  const rows = (some: LogThing[], here = false) => some.map((t) => <Row key={t.id} t={t} here={here} last={last} onDate={setLast} onLeave={() => box.current?.close()} />);

  return (
    <Panel shown ref={box} aria-label="Log something" onClose={onClose} className="panel-side">
      <div className="px-4 pb-3 pt-2 desk:pt-4">
        <h1 tabIndex={-1} className="sr-only">Log something</h1>
        <div className="flex items-center gap-1.5">
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 text-mut focus-within:border-acc">
            <MagnifyingGlass size={20} className="shrink-0" aria-hidden />
            <input ref={field} value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" enterKeyHint="search" placeholder={list ? `Search ${list.name}` : "What do you want to log?"} aria-label="Search something to log"
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="relative -mr-1.5 inline-flex size-9 items-center justify-center after:absolute after:-inset-1"><X size={16} /></button>}
          </label>
          <button type="button" onClick={() => box.current?.close()} aria-label="Close" className="-mr-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut"><X size={20} /></button>
        </div>
        <div aria-busy={stale} className={`-mx-4 mt-2 max-h-[min(56dvh,var(--room,100dvh))] overflow-y-auto overscroll-contain px-4 transition-opacity desk:max-h-[calc(100dvh-110px)] ${stale && got ? "opacity-60" : ""} ${find ? "min-h-[min(30dvh,var(--room,100dvh))]" : ""}`}>
          {got === null ? <div role="status" aria-label="Loading" className="mt-2 h-44 animate-pulse rounded-card bg-segb/60" />
            : !data ? (
              <>
                <p className="flex min-h-14 items-center justify-between gap-3 px-1 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => setAgain(again + 1)} className="min-h-11 font-medium text-acc">Try again</button></p>
                {find && <WriteDown key={find} name={find} />}
              </>
            )
            : (
              <>
                {!find && !list && (
                  <>
                    <div className="flex min-h-10 items-center justify-between gap-3 px-1">
                      <button type="button" aria-expanded={cities} onClick={() => setCities(!cities)} className="inline-flex min-h-10 min-w-0 items-center gap-1.5 text-sm font-medium text-mut">
                        <span className="truncate">{data.near === "phone" ? "Near you" : data.near ? `Around ${data.near}` : "Choose a city"}</span>
                        <CaretDown size={13} weight="bold" className={`shrink-0 transition-transform ${cities ? "rotate-180" : ""}`} aria-hidden />
                      </button>
                      {locateButton}
                    </div>
                    {cities && <Cities chosen={city} onPick={(c) => { setCity(c); setCities(false); if (!c && !at) locate(false); }} />}
                    {data.here && (
                      <section className="mb-2 overflow-hidden rounded-card border border-acc bg-tint/50 px-2.5 pt-2">
                        <h2 className="px-1 text-[13px] font-semibold text-tk">You&rsquo;re here</h2>
                        <ul>{rows([data.here], true)}</ul>
                      </section>
                    )}
                  </>
                )}
                {list && (
                  <button type="button" aria-label={`${list.name}, back to all`} onClick={() => { setList(null); setQ(""); }} className={`${chip(true)} mb-1.5 max-w-full`}>
                    <span className="truncate">{list.name}</span><X size={13} weight="bold" className="shrink-0" aria-hidden />
                  </button>
                )}
                {find && !list && !stale && (empty || data.close) && <Unlisted key={find} q={find} has={[]} open last={last} onDate={setLast} onLeave={() => box.current?.close()} />}
                {find && !list && data.mine.length > 0 && <h2 className="flex min-h-9 items-center text-sm font-medium text-mut">{data.close ? "Did you mean" : "On your lists"}</h2>}
                {data.mine.length > 0 && <ul>{rows(data.mine)}</ul>}
                {!find && !list && data.own.length > 0 && <Own lists={data.own} onPick={(l) => { setList(l); setQ(""); }} />}
                {!data.mine.length && !data.here && !data.own.length && !(find && empty) && !find && <p className="px-1 pb-2 text-[15px] text-mut">{list ? "Nothing here is still open. Search to log something again." : data.near ? "Nothing close by that is still open on your lists." : "Search for anything, or see what is near you."}</p>}
                {find && list && !data.mine.length && <p className="px-1 py-3 text-[15px] text-mut">Nothing on this list is called &ldquo;{find}&rdquo;.</p>}
                {(data.others.length > 0 || data.lists.length > 0) && (
                  // Opens by itself when your own lists have nothing: then this is the answer.
                  <details key={`${find}${data.mine.length > 0}`} open={!!find && !data.mine.length} className="group mt-1.5 text-mut">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-1 text-sm font-medium [&::-webkit-details-marker]:hidden">
                      {data.close && !data.mine.length ? "Did you mean" : "Not on your lists"}<span className="tabular-nums">{data.others.length + data.lists.length}</span>
                      <CaretDown size={14} weight="bold" className="transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <ul>{rows(data.others)}</ul>
                    {data.lists.length > 0 && (
                      <ul>
                        {data.lists.map((l) => (
                          <li key={l.id}>
                            <Link href={`/l/${l.slug}`} onClick={() => box.current?.close()} className="flex min-h-[52px] items-center gap-3 px-1">
                              <span className="opacity-60"><CategoryTile categoryKey={l.type} look={l.look} size={32} /></span>
                              <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                              <span className="text-sm tabular-nums">{l.total > 1000 ? "List" : `List of ${l.total}`}</span><CaretRight size={14} aria-hidden />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                )}
                {find && !list && !stale && !empty && !data.close && <Unlisted key={find} q={find} has={[...data.mine, ...data.others]} open={false} last={last} onDate={setLast} onLeave={() => box.current?.close()} />}
              </>
            )}
        </div>
      </div>
    </Panel>
  );
}

/** Without a connection there is nothing to pick from: the name is kept, and the right one is picked later (noted.tsx). */
function WriteDown({ name }: { name: string }) {
  const [state, setState] = useState<"ask" | "done" | "full">("ask");
  if (state !== "ask") return <p role="status" className="px-1 pb-2 text-[15px]">{state === "done" ? <>&ldquo;{name}&rdquo; is written down. Pick the right one on Home once you&rsquo;re online.</> : "This device has no room left to keep it."}</p>;
  return (
    <button type="button" onClick={() => setState(writeDown(name) ? "done" : "full")} className="flex min-h-[58px] w-full items-center gap-3 border-t border-line px-1 py-2 text-left">
      <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">Write down &ldquo;{name}&rdquo;</span>
      <NotePencil size={22} className="mr-1.5 shrink-0 text-mut" aria-hidden />
    </button>
  );
}

/** Where to look around instead: the cities they ticked last, or any other by name. */
function Cities({ chosen, onPick }: { chosen: City | null; onPick: (c: City | null) => void }) {
  const [q, setQ] = useState(""), [before, setBefore] = useState<City[]>([]), [found, setFound] = useState<{ q: string; hits: City[] }>({ q: "", hits: [] });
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
  const some = word.length >= 2 ? found.hits : chosen && !before.some((c) => c.id === chosen.id) ? [chosen, ...before] : before;
  return (
    <div className="mb-2 rounded-card border border-edge bg-card/70 p-2.5">
      <label className="flex min-h-11 items-center gap-2 rounded-full border border-edge bg-pill px-3 text-mut focus-within:border-acc">
        <MapPin size={18} className="shrink-0" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" enterKeyHint="search" placeholder="Another city" aria-label="Another city"
          className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
      </label>
      <div aria-live="polite" className="mt-2 flex flex-wrap gap-2">
        {word.length < 2 && <button type="button" className={chip(!chosen)} onClick={() => onPick(null)}><NavigationArrow size={14} weight="bold" aria-hidden />Near you</button>}
        {some.map((c) => <button key={c.id} type="button" className={chip(chosen?.id === c.id)} onClick={() => onPick({ id: c.id, name: c.name })}>{c.name}</button>)}
        {word.length >= 2 && found.q === word && !found.hits.length && <p className="px-1 text-sm text-mut">We don&rsquo;t have a city with that name.</p>}
      </div>
    </div>
  );
}

/** Nothing close by counts for them, as for cars or films: then it starts from their lists, the one they last logged on first. */
function Own({ lists, onPick }: { lists: LogList[]; onPick: (l: LogList) => void }) {
  return (
    <section>
      <h2 className="flex min-h-9 items-center text-sm font-medium text-mut">Your lists</h2>
      <ul>
        {lists.map((l) => (
          <li key={l.id} className="border-b border-line last:border-b-0">
            <button type="button" onClick={() => onPick(l)} className="flex min-h-[56px] w-full items-center gap-3 px-1 text-left">
              <CategoryTile categoryKey={l.type} look={l.look} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{l.name}</span>
                {l.last && <span className="block truncate text-[13px] text-mut">Last: {l.last}</span>}
              </span>
              <CaretRight size={14} className="shrink-0 text-mut" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One thing. Its name opens its page; the box ticks it, and then the date and the rest can be added right below. A log made here
 * just now goes off with the same box. One from before never does: then the box opens it, or asks when the new visit was.
 */
function Row({ t, here = false, made = null, last, onDate, onLeave }: { t: LogThing; here?: boolean; /** Its log, made a moment ago. */ made?: QuickLog | null; last: When | null; onDate: (w: When) => void; onLeave: () => void }) {
  const before = t.logged && t.way !== "spotted";
  const [on, setOn] = useState(t.logged || !!made), [busy, setBusy] = useState(false);
  /** The log made here, once it is ticked or, for another visit, opened. */
  const [saver, setSaver] = useState<QuickLog | null>(made);
  /** Something spotted before: what was filled in then. */
  const [had, setHad] = useState<{ log: EntityLog; photos: number } | undefined>(undefined);
  const [filled, setFilled] = useState(false), [saw, setSaw] = useState(false), [photos, setPhotos] = useState(0), [sure, setSure] = useState(false);
  const [form, setForm] = useState<LogFormData | "loading" | "failed" | null>(null);
  const [said, setSaid] = useState<string | null>(null), [gone, setGone] = useState<QuickLog | null>(null);
  const through = !on && t.done, FAILED = "That didn\u2019t work. Check your connection and try again.";

  const load = async () => { setForm("loading"); setForm((await logForm(t.id).catch(() => null)) ?? "failed"); };
  const tick = async () => {
    setSaid(null);
    if (saver) return before && !filled ? setSaver(null) : photos && !sure ? setSure(true) : takeOff();
    if (before) {
      if (t.repeatable) return setSaver(new QuickLog(t, true));
      return form ? setForm(null) : load();
    }
    // Spotted before: a plain tick goes off again, one with details opens first.
    if (on) {
      setBusy(true);
      const r = await wayDetails(t.id, "spotted").catch((e: unknown) => { unstable_rethrow(e); return null; });
      setBusy(false);
      if (!r?.ok || !r.log) return setSaid(FAILED);
      if (isBare(r.log) && !r.photos) return takeOff(new QuickLog(t));
      const { year, month, day, note } = r.log;
      setHad({ log: r.log, photos: r.photos ?? 0 }); setPhotos(r.photos ?? 0);
      return setSaver(new QuickLog(t, false, { ...(year && { year, month, day }), ...(note && { note }) }));
    }
    const made = new QuickLog(t);
    setBusy(true); setOn(true); setGone(null); setSaver(made);
    const ok = await made.tick().catch((e: unknown) => { unstable_rethrow(e); return false; });
    setBusy(false);
    if (ok) return;
    setOn(false); setSaver(null); setSaid(FAILED);
  };
  const takeOff = async (it = saver) => {
    if (!it) return;
    setBusy(true); setSure(false); setSaver(null); setOn(before);
    const ok = await it.remove().catch((e: unknown) => { unstable_rethrow(e); return false; });
    setBusy(false);
    if (!ok) { setOn(true); setSaver(it); setSaid(FAILED); return; }
    if (!it.bare && !photos) setGone(it);
    setFilled(false); setPhotos(0); setHad(undefined);
  };
  const putBack = async () => {
    if (!gone) return;
    setBusy(true);
    const ok = (!t.way || await gone.tick()) && await gone.save({}).catch(() => false);
    setBusy(false);
    // Folded: what was filled in stands on its page.
    if (ok) { setOn(true); setGone(null); setSaid("Your log is back."); } else setSaid(FAILED);
  };
  const label = saver ? (before && !filled ? `Close: ${t.name}` : `Untick ${t.name}`) : before ? `${t.repeatable ? "Log another time" : "Change your log"}: ${t.name}` : on ? `Untick ${t.name}` : `Tick ${t.name}`;

  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex min-h-[54px] items-center gap-3 px-1">
        <Link href={`/e/${t.id}/${t.slug}`} onClick={onLeave} className="flex min-w-0 flex-1 items-center gap-3 py-2">
          <span className={t.list && !here ? "opacity-60" : ""}><CategoryTile categoryKey={t.type} look={kindLook(t.type, t.what) ?? venueLook(t.uses)} size={34} /></span>
          <span className="min-w-0 flex-1">
            <FitName name={branchOf(t.type, t.name).name} />
            <Small>{t.type !== "country" && <Flag code={t.country} size={14} />}<span className="truncate">{[t.own ? (t.what ? t.what[0].toUpperCase() + t.what.slice(1) : "Added by you") : branchOf(t.type, t.name).address ?? category(t.type).label, t.own && t.city, t.way && t.way[0].toUpperCase() + t.way.slice(1), here && before ? "Logged before" : null, !here && t.metres !== null && t.metres < 100_000 ? distance(t.metres) : null, t.closed].filter(Boolean).join(" · ")}</span></Small>
          </span>
        </Link>
        <button type="button" disabled={busy} aria-pressed={on} aria-label={label} onClick={() => void tick()}
          className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center">
          {through ? <LinkedBox /> : (
            <span className={`inline-flex size-[26px] items-center justify-center rounded-tick border-2 transition-colors ${on ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" /></span>
          )}
        </button>
      </div>
      {said && <p role="status" className="pb-2.5 pl-[50px] pr-1 text-sm">{said}</p>}
      {gone && !on && <p role="status" className="flex items-center gap-3 pb-1 pl-[50px] pr-1 text-sm text-mut">Your log is gone.<button type="button" disabled={busy} onClick={() => void putBack()} className="min-h-10 font-medium text-acc">Undo</button></p>}
      {sure && (
        <div className="flex items-center gap-1 pb-2.5 pl-[50px] pr-1">
          <span className="flex-1 text-sm text-mut">Remove this log and its {photos === 1 ? "photo" : "photos"}?</span>
          <button type="button" onClick={() => setSure(false)} className="min-h-11 rounded-full px-3 text-sm font-medium text-mut">Keep</button>
          <button type="button" onClick={() => void takeOff()} className="min-h-11 rounded-full bg-[var(--motor-deep)] px-4 text-sm font-semibold text-card">Remove</button>
        </div>
      )}
      {saver && (
        <>
          {before && <p className="pl-[50px] pr-1 text-sm text-mut">When was it this time?</p>}
          <QuickLogLine t={t.way === "spotted" ? { id: t.id, fields: spottedFields(t.fields) } : t} saver={saver} had={had} last={last} fresh={before} onDate={onDate} onFilled={(more) => { setFilled(true); if (more.fields?.saw) setSaw(true); }} onPhotos={setPhotos} />
          {/* What they saw decides on which lists it is, so no guess any more. */}
          {t.list && !here && !before && !saw && <p className="-mt-1 pb-2.5 pl-[50px] pr-1 text-sm text-mut">On <Link href={`/l/${t.list.slug}`} onClick={onLeave} className="font-medium text-acc">{t.list.name}</Link>, a list you don&rsquo;t follow yet.</p>}
          {t.own && <KeepOn id={t.id} type={t.type} />}
        </>
      )}
      {form && (
        <div className="mx-1 mb-3 mt-1 rounded-card border border-edge bg-card/70 p-3.5 text-ink">
          {form === "loading" ? <div role="status" aria-label="Loading" className="h-24 animate-pulse rounded-tabs bg-segb/60" />
            : form === "failed" ? <p className="flex items-center justify-between gap-3 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => void load()} className="min-h-11 font-medium text-acc">Try again</button></p>
            : <LogForm {...form} entityId={t.id} name={t.name} onLeave={onLeave} onSaved={(removed) => { setForm(null); if (removed) setOn(false); setSaid(removed ? "Your log is gone." : "Saved."); }} />}
        </div>
      )}
    </li>
  );
}

type Fresh = { key: string; /** A title we know by name. */ qid?: number; name: string; place: Place | null; type?: string; kind: string | null; line: string };
/**
 * What we don't have (Alex, 26 Dec 2026): places out of our files, any other place after a tap on the map, or only the name. A tick
 * logs it at once, in their diary; where to keep it is asked after that.
 */
function Unlisted({ q, has, open: first, last, onDate, onLeave }: { q: string; /** What stands above it already. */ has: LogThing[]; open: boolean; last: When | null; onDate: (w: When) => void; onLeave: () => void }) {
  const [open, setOpen] = useState(first), [map, setMap] = useState(false);
  const [places, setPlaces] = useState<KnownPlace[] | null>(null);
  const [made, setMade] = useState<Record<string, { thing: LogThing; saver: QuickLog | null }>>({});
  const [busy, setBusy] = useState<string | null>(null), [failed, setFailed] = useState<{ of: string; why: string } | null>(null);
  const keys = useRef<Record<string, string>>({}), [found, setFound] = useState<Fresh[]>([]);
  // Films, books, series and games we only know by name.
  const [titles, setTitles] = useState<KnownTitle[]>([]);
  useEffect(() => {
    if (!open) return;
    let gone = false;
    void knownTitles(q).then((r) => { if (!gone) setTitles(r); }, () => {});
    void knownPlaces(q).then((r) => { if (!gone) setPlaces(r); }, () => { if (!gone) setPlaces([]); });
    return () => { gone = true; };
  }, [open, q]);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="flex min-h-11 items-center gap-1.5 text-sm font-medium text-mut"><Plus size={14} weight="bold" aria-hidden />Something else</button>;

  const plain = plainWords(q), taken = new Set(has.map((t) => plainWords(t.name)));
  const rows: Fresh[] = [...found,
    ...titles.slice(0, 5).map((t) => ({ key: `title ${t.qid}`, qid: t.qid, name: t.name, place: null, type: t.type, kind: category(t.type).label, line: t.about ?? "" })),
    ...(places ?? []).filter((p) => !taken.has(plainWords(p.name))).slice(0, 5).map((p) => ({ key: `${p.name} ${p.place.lat} ${p.place.lng}`, name: p.name, place: p.place, type: p.type, kind: p.kind, line: p.line }))];
  // Nothing twice: a name of their own that is there already stands above.
  const own: Fresh | null = has.some((t) => t.own && plainWords(t.name) === plain) ? null : { key: "own", name: q, place: null, kind: null, line: "Only you see it" };
  const log = async (f: Fresh) => {
    if (busy) return;
    setBusy(f.key); setFailed(null);
    // One key per row, so a second try after a lost answer logs it once.
    const key = (keys.current[f.key] ??= newKey());
    const r = await (f.qid ? logKnown(key, f.type ?? "", f.qid, f.name) : logOwn(key, f.name, f.place, f.type)).catch((e: unknown) => { unstable_rethrow(e); return null; });
    setBusy(null);
    if (!r?.ok) return setFailed({ of: f.key, why: r?.error ?? "That didn\u2019t work. Check your connection and try again." });
    setMade((m) => ({ ...m, [f.key]: { thing: r.thing, saver: r.log ? new QuickLog(r.thing, false, {}, r.log) : null } }));
  };
  const row = (f: Fresh) => {
    const m = made[f.key];
    if (m) return <Row key={f.key} t={m.thing} made={m.saver} last={last} onDate={onDate} onLeave={onLeave} />;
    return (
      <li key={f.key} className="border-b border-line last:border-b-0">
        <button type="button" disabled={!!busy} onClick={() => void log(f)} aria-label={f.place || f.qid ? `Log ${f.name}` : `Add ${f.name} yourself`} className={`flex min-h-[54px] w-full items-center gap-3 px-1 text-left ${busy === f.key ? "animate-pulse" : ""}`}>
          <CategoryTile categoryKey={f.type ?? "other"} look={kindLook(f.type ?? "other", f.kind)} size={34} />
          <span className="min-w-0 flex-1 py-2">
            <span className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{f.place || f.qid ? f.name : <>Add &ldquo;{f.name}&rdquo; yourself</>}</span>
            <Small><span className="truncate">{[f.kind && f.kind[0].toUpperCase() + f.kind.slice(1), f.line].filter(Boolean).join(" \u00b7 ")}</span></Small>
          </span>
          <span aria-hidden className="mr-px inline-flex size-[26px] shrink-0 rounded-tick border-2 border-ring" />
        </button>
        {failed?.of === f.key && <p role="status" className="pb-2.5 pl-[50px] pr-1 text-sm">{failed.why}</p>}
      </li>
    );
  };
  return (
    <section>
      <h2 className="flex min-h-9 items-center text-sm font-medium text-mut">Not on any list yet</h2>
      <ul>
        {rows.map(row)}
        {!places && <li role="status" aria-label="Looking for places" className="my-2 h-10 animate-pulse rounded-tabs bg-segb/60" />}
        {own && row(own)}
      </ul>
      {places?.length ? <p className="px-1 pt-1.5 text-xs text-mut">Places from <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer" className="underline">Overture Maps</a></p> : null}
      {map ? (
        <PlaceSearch start={q} pending={!!busy} onBack={() => setMap(false)} onPick={(name, place, type) => {
          const f = { key: `map ${name} ${place.lat} ${place.lng}`, name, place, type, kind: place.kind ?? null, line: [place.address, place.city].filter(Boolean).join(", ") || "On the map" };
          setFound((all) => (all.some((x) => x.key === f.key) ? all : [f, ...all])); setMap(false);
          if (!made[f.key]) void log(f);
        }} />
      ) : (
        <button type="button" onClick={() => setMap(true)} className="flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium text-acc"><MapPin size={15} weight="bold" aria-hidden />Find it on the map</button>
      )}
    </section>
  );
}

/** Where something we don't have is kept: only in their diary, or on lists of their own as well. */
function KeepOn({ id, type }: { id: string; type: string }) {
  const [lists, setLists] = useState<{ id: string; name: string; on: boolean }[]>([]);
  const [busy, setBusy] = useState(false), [why, setWhy] = useState<string | null>(null), [naming, setNaming] = useState(false), [name, setName] = useState("");
  useEffect(() => { void listsFor(id).then((r) => { if (r.ok) setLists(r.data.map((l) => ({ id: l.id, name: l.name, on: l.on }))); }, () => {}); }, [id]);
  const NO = "That didn\u2019t work. Check your connection and try again.";
  const put = async (which: string[], on: boolean) => {
    setBusy(true); setWhy(null);
    for (const l of which) {
      const r = await (on ? addToOwnList(l, [{ id, name: "", type, country: null }]) : removeFromOwnList(l, id)).catch(() => null);
      if (!r?.ok) { setWhy(r?.error ?? NO); break; }
      setLists((all) => all.map((x) => (x.id === l ? { ...x, on } : x)));
    }
    setBusy(false);
  };
  const make = async () => {
    const called = name.trim();
    setNaming(false); setName("");
    if (!called) return;
    setBusy(true); setWhy(null);
    const r = await makeList({ name: called, category: type, picks: [{ id, name: "", type, country: null }], sees: "private", details: [], ranked: false,
      fields: { description: "", themes: null, icon: null, hue: null, tick_word: null, show_total: null, under: null } }).catch(() => null);
    setBusy(false);
    if (r?.ok) setLists((all) => [{ id: r.data.id, name: called, on: true }, ...all]); else setWhy(r?.error ?? NO);
  };
  const on = lists.filter((l) => l.on);
  return (
    <div role="group" aria-label="Keep it on" className="-mt-1 pb-3 pl-[50px] pr-1">
      <p className="text-sm text-mut">Keep it on</p>
      <div className={LINE}>
        <button type="button" disabled={busy} aria-pressed={!on.length} onClick={() => void put(on.map((l) => l.id), false)} className={chip(!on.length)}>Only my diary</button>
        {lists.map((l) => <button key={l.id} type="button" disabled={busy} aria-pressed={l.on} onClick={() => void put([l.id], !l.on)} className={chip(l.on)}>{l.name}</button>)}
        {naming ? (
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void make()} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
            aria-label="Name of the new list" placeholder="Name of the list" enterKeyHint="done" autoComplete="off" maxLength={120} className="min-h-10 w-48 shrink-0 rounded-full border border-acc bg-card px-3.5 text-base outline-none" />
        ) : <button type="button" disabled={busy} onClick={() => setNaming(true)} className={chip(false)}><Plus size={13} weight="bold" aria-hidden />New list</button>}
      </div>
      {why && <p role="status" className="pt-1 text-sm">{why}</p>}
    </div>
  );
}
const Small = ({ children }: { children: ReactNode }) => <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-mut">{children}</span>;
