"use client";

import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CaretDown, CaretLeft, Check, MagnifyingGlass, MapPin, Plus } from "@phosphor-icons/react";
import { locate } from "@/app/near-actions";
import { finishStart, startFirst, startThings, startTitles, type StartFirst, type StartPlace, type StartThing, type StartThings, type StartTitle } from "@/app/start-actions";
import { Cities, type City } from "@/components/city-pick";
import { CategoryIcon, CategoryTile } from "@/components/icon";
import { HomePreview } from "@/components/start/home-preview";
import { ThemeRound } from "@/components/start/theme-round";
import { TickRow } from "@/components/start/tick-row";
import { change, useDraft } from "@/components/start/draft";
import { Examples, OwnList } from "@/components/start/own";
import { listLook } from "@/lib/categories";
import { guessLook, TITLES } from "@/lib/own-lists";
import { asCategory, headingOf, hueVars, plural } from "@/lib/categories";
import { groupByTheme } from "@/lib/home-themes";
import { sizeText } from "@/lib/explore";
import { inWords } from "@/lib/list-parts";
import { findSpot, noSpotState, onSpot, spotState } from "@/lib/spot";
import { addTicks } from "@/lib/open-ticks";
import { APP_NAME } from "@/lib/site";
import { FIRST_LISTS, firstLists } from "@/lib/start-order";
import { themeLook } from "@/lib/theme-look";
import type { StartList, StartTheme } from "@/lib/start-data";

const CARD = "overflow-hidden rounded-card border border-edge bg-card";
const FEW_THINGS = 12, FEW_FIRST = 5;
const STEPS = ["themes", "lists", "ticks"] as const;
/** A list of their own, for what fits no theme, stands beside the three steps. "save": without an account, their Home with the pop-up that keeps it. */
type Step = (typeof STEPS)[number] | "examples" | "own" | "save";
const CORNER = "inline-flex min-h-11 w-24 items-center justify-end px-1 text-[15px] font-medium";
const flip = <T,>(all: T[], x: T) => (all.includes(x) ? all.filter((y) => y !== x) : [...all, x]);
const plain = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** The types somebody chose of a list, as far as they are still there. */
const typesOf = (chosen: Record<string, string[]>, l: StartList) => (chosen[l.id] ?? []).filter((id) => l.types.some((t) => t.id === id));

export function StartFlow({ themes, lists, city, signedIn }: { themes: StartTheme[]; lists: StartList[]; city: City | null; signedIn: boolean }) {
  const d = useDraft(), router = useRouter(), sp = useSearchParams();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle"), [asked, setAsked] = useState(0);
  const mine = themes.filter((t) => d.themes.includes(t.id)), chosen = d.lists.flatMap((id) => lists.find((l) => l.id === id && l.themes.some((t) => d.themes.includes(t))) ?? []);
  // A tick counts as long as the list it was made on is still chosen.
  const things = Object.keys(d.ticks).filter((id) => chosen.some((l) => l.id === d.ticks[id]));
  // In the address, so the back button of the phone goes one step back.
  const made = d.own?.items.length ? d.own : null;
  const want = sp.get("step"), step: Step = want === "save" && !signedIn && (chosen.length || made) ? "save" : want === "own" && d.own ? "own" : want === "own" || want === "examples" ? "examples" : (want === "ticks" || want === "save") && chosen.length ? "ticks" : (want === "lists" || want === "ticks") && mine.length ? "lists" : "themes";
  const go = (s: Step) => { window.history.pushState(null, "", s === "themes" ? "/start" : `/start?step=${s}`); window.scrollTo(0, 0); };

  const finish = async () => {
    if (!signedIn) {
      // One list of ours: its real page with their ticks, which asks to save them itself. What that page can't take along goes the other way.
      const [only] = chosen;
      if (chosen.length === 1 && !made && !typesOf(d.types, only).length && things.every((id) => /^\d+$/.test(id) && !d.titles[id])) {
        addTicks(only.id, things);
        return router.push(`/l/${only.slug}?save=1`);
      }
      return go("save");
    }
    setState("busy");
    // A theme somebody picked that their lists alone would not show, such as Cars for race tracks.
    const shown = new Set(groupByTheme(chosen, themes.map((t) => ({ ...t, shown: null }))).flatMap((g) => g.theme?.id ?? []));
    const extra = mine.filter((t) => !shown.has(t.id) && chosen.some((l) => l.themes.includes(t.id))).map((t) => t.id);
    const r = await finishStart({ themes: extra, lists: chosen.map((l) => l.id), types: Object.fromEntries(chosen.flatMap((l) => { const t = typesOf(d.types, l); return t.length ? [[l.id, t]] : []; })), things, names: Object.fromEntries(Object.entries(d.titles).map(([id, t]) => [id, t.name])), own: made }).catch(() => ({ ok: false, slug: undefined }));
    if (!r.ok) { change({ save: false }); return setState("failed"); }
    // With nothing else to look at they go on with the list they made.
    router.replace(r.slug && !chosen.length ? `/l/${r.slug}` : "/");
    change(null);
  };
  // Back from signing in with the last button pressed: save it, once.
  const saving = signedIn && d.save, started = useRef(false), run = useRef(finish);
  useEffect(() => { run.current = finish; });
  useEffect(() => {
    if (!saving) { started.current = false; return; }
    if (started.current) return;
    started.current = true;
    void run.current();
  }, [saving]);
  // Next keeps a page you left: coming back starts fresh, not on the last message.
  useEffect(() => () => setState("idle"), []);
  if (saving || state === "busy") return <p role="status" className="m-auto px-6 py-24 text-lg font-medium">{chosen.length ? "Putting your lists on Home…" : "Saving your list…"}</p>;

  const at = step === "examples" ? 1 : step === "own" || step === "save" ? 2 : STEPS.indexOf(step);
  const back = () => go(step === "save" ? (chosen.length ? "ticks" : "own") : step === "own" ? "examples" : step === "examples" ? "themes" : STEPS[at - 1]);
  return (
    <>
      <div className="mx-auto w-full max-w-xl flex-1 px-4 pb-32 pt-4">
        <div className="flex min-h-11 items-center justify-between">
          {at > 0
            ? <button type="button" aria-label="Back" onClick={back} className="inline-flex size-11 items-center justify-center rounded-full border border-edge bg-pill"><CaretLeft size={20} aria-hidden /></button>
            : <span className="w-24 px-1 font-display text-lg font-semibold tracking-[-0.03em]">{APP_NAME}</span>}
          <span role="img" aria-label={`Step ${at + 1} of 3`} className="flex gap-1.5">{STEPS.map((s, i) => <i key={s} className={`size-1.5 rounded-full ${i <= at ? "bg-ink" : "bg-ring/50"}`} />)}</span>
          {signedIn ? <Link href="/" onClick={() => change(null)} className={`${CORNER} text-tk`}>Skip</Link>
            // On the first screen it stands below the button.
            : at === 0 || step === "save" ? <span className="w-24" />
            : <Link href="/login" className={`${CORNER} text-tk`}>Sign in</Link>}
        </div>
        {step === "save" ? <HomePreview lists={chosen} d={d} shown={asked} /> : step === "examples" ? <Examples onPick={() => go("own")} /> : step === "own" ? <OwnList /> : step === "themes" ? <Themes themes={themes} onOwn={() => go(d.own ? "own" : "examples")} /> : step === "lists" ? <Lists themes={mine} lists={lists} /> : <Ticks lists={chosen} city={city} />}
        {state === "failed" && <p role="alert" className="mt-4 px-1 text-[15px] font-medium">That didn&rsquo;t work. What you chose is still here, try again.</p>}
      </div>
      <div className={`pointer-events-none fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-bg from-60% to-transparent px-4 ${step === "themes" && !signedIn ? "pb-[max(6px,env(safe-area-inset-bottom))]" : "pb-[max(20px,env(safe-area-inset-bottom))]"} pt-8 short:pt-4`}>
        {step === "examples" ? null : step === "save" ? <Main onClick={() => setAsked(asked + 1)}>{chosen.length + (made ? 1 : 0) > 1 ? "Save my lists" : "Save my list"}</Main> : step === "own" ? <Main off={!made} onClick={finish}>{signedIn ? "Keep this list" : "Next"}</Main>
          : step === "themes" ? <><Main off={!mine.length} onClick={() => go("lists")}>Next</Main>
            {!signedIn && <p className="pointer-events-auto mx-auto flex min-h-11 max-w-xl items-center justify-center text-[15px] text-mut">Have an account?<Link href="/login" className="inline-flex min-h-11 items-center px-1.5 font-medium text-acc">Sign in</Link></p>}</>
          : step === "lists" ? <Main off={!chosen.length} onClick={() => go("ticks")}>{chosen.length ? `Next, with ${chosen.length} ${chosen.length === 1 ? "list" : "lists"}` : "Follow at least one"}</Main>
          : <Main onClick={finish}>{signedIn ? "Go to Home" : things.length ? `Next, with ${things.length} ticked` : "Next"}</Main>}
      </div>
    </>
  );
}

function Main({ off = false, onClick, children }: { off?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" disabled={off} onClick={onClick} className="btn pointer-events-auto mx-auto block min-h-[54px] w-full max-w-xl px-5 disabled:opacity-45">{children}</button>;
}
function Title({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <>
      <h1 className="mt-4 text-balance px-1 font-display text-[32px] short:mt-1 short:text-[28px] font-semibold leading-[1.05] tracking-[-0.03em]">{children}</h1>
      {sub && <p className="mt-2 px-1 text-mut">{sub}</p>}
    </>
  );
}

/** So many round icons stand on the first screen, with a list of their own as the ninth (Alex, 30 Dec 2026). */
const FIRST_THEMES = 8;
/** What somebody likes, in round icons that fit without scrolling. */
function Themes({ themes, onOwn }: { themes: StartTheme[]; onOwn: () => void }) {
  const d = useDraft(), own = d.own && (d.own.name.trim() || d.own.items.length) ? d.own : null, look = own && listLook("other", guessLook(own.name, "other"));
  const [open, setOpen] = useState(false), rest = themes.slice(FIRST_THEMES), all = open || rest.some((t) => d.themes.includes(t.id));
  const round = (t: StartTheme) => {
    const [icon, hue] = themeLook(t.key), v = hueVars(hue);
    return <ThemeRound key={t.id} name={t.name} on={d.themes.includes(t.id)} style={{ background: v.tint, color: v.deep }} onTap={() => change({ themes: flip(d.themes, t.id) })}><CategoryIcon name={icon} size={30} /></ThemeRound>;
  };
  return (
    <>
      <Title>What do you like to keep track of?</Title>
      <div role="group" aria-label="Themes" className="mt-6 grid grid-cols-3 gap-x-1 gap-y-5 short:mt-4 short:gap-y-3">
        {themes.slice(0, FIRST_THEMES).map(round)}
        <ThemeRound name={own?.name.trim() || "Your own list"} dashed={!look} style={look ? { background: hueVars(look.hue).tint, color: hueVars(look.hue).deep } : undefined} onTap={onOwn}>
          {look ? <CategoryIcon name={look.icon} size={30} /> : <Plus size={24} weight="bold" aria-hidden />}
        </ThemeRound>
        {all && rest.map(round)}
      </div>
      {!all && rest.length > 0 && <button type="button" onClick={() => { setOpen(true); /* On a small phone the new row comes behind the button at the bottom. */ requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight })); }} className="mx-auto mt-3 flex min-h-11 items-center px-4 text-[15px] font-medium text-acc short:mt-1">{rest.length} more {rest.length === 1 ? "theme" : "themes"}</button>}
    </>
  );
}

function Lists({ themes, lists }: { themes: StartTheme[]; lists: StartList[] }) {
  const d = useDraft(), by = new Map(lists.map((l) => [l.id, l]));
  const [open, setOpen] = useState<number[]>([]);
  // A list in two of your themes stands under the first one only.
  const groups = themes.reduce<{ t: StartTheme; some: StartList[] }[]>((all, t) => {
    const seen = new Set(all.flatMap((g) => g.some));
    return [...all, { t, some: t.lists.flatMap((id) => by.get(id) ?? []).filter((l) => !seen.has(l)) }];
  }, []).filter((g) => g.some.length > 0);
  const row = (l: StartList) => {
    const on = d.lists.includes(l.id), size = sizeText({ ...l, under: l.category });
    return (
      <li key={l.id} className="border-b border-line last:border-b-0">
        <button type="button" aria-pressed={on} onClick={() => change({ lists: flip(d.lists, l.id) })} className="flex min-h-[66px] w-full items-center gap-3.5 px-4 py-2 text-left focus-visible:-outline-offset-2">
          <CategoryTile categoryKey={l.categoryKey} look={l.look} />
          <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium leading-snug">{l.name}</span>{size && <span className="block text-sm text-mut">{size}</span>}</span>
          <span aria-hidden className={`inline-flex size-10 shrink-0 items-center justify-center rounded-full ${on ? "bg-[var(--b2)] text-white" : "bg-tint text-tk"}`}>{on ? <Check size={18} weight="bold" /> : <Plus size={18} weight="bold" />}</span>
        </button>
        {on && l.types.length > 0 && <Which list={l} />}
      </li>
    );
  };
  return (
    <>
      <Title>Lists for you</Title>
      {groups.map(({ t, some }) => {
        const first = firstLists(some.map((l) => ({ l, category: l.category, placed: l.placed.includes(t.id) }))).map((x) => x.l), few = some.length <= FIRST_LISTS + 1;
        // What they chose behind "Show all" stays in sight when they come back.
        const all = !few && (open.includes(t.id) || some.some((l) => d.lists.includes(l.id) && !first.includes(l)));
        const kinds = [...new Set(some.map((l) => l.category))];
        return (
          <section key={t.id} aria-labelledby={`t${t.id}`} className="mt-5">
            <h2 id={`t${t.id}`} className="mb-2 heading">{t.name}</h2>
            {all ? kinds.map((k) => (
              <Fragment key={k ?? ""}>
                <h3 className="mb-2 mt-4 px-1 text-[15px] font-medium text-mut">{asCategory(k) ? headingOf(k!) : "Other"}</h3>
                <ul className={CARD}>{some.filter((l) => l.category === k).map(row)}</ul>
              </Fragment>
            )) : (
              <ul className={CARD}>
                {(few ? [...new Set([...first, ...some])] : first).map(row)}
                {!few && <li><button type="button" onClick={() => setOpen([...open, t.id])} className="flex min-h-[52px] w-full items-center justify-between px-4 font-medium text-acc focus-visible:-outline-offset-2">Show all {some.length}<CaretDown size={16} className="text-mut" aria-hidden /></button></li>}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}

/** All of a list, or only some types of it. All is on until somebody picks one. */
function Which({ list: l }: { list: StartList }) {
  const d = useDraft(), some = typesOf(d.types, l);
  const set = (ids: string[]) => change({ types: { ...d.types, [l.id]: ids } });
  const pill = (on: boolean) => `min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium ${on ? "border-ink bg-ink text-bg" : "border-edge bg-pill"}`;
  return (
    <div role="group" aria-label={`What of ${l.name}`} className="flex gap-2 overflow-x-auto pb-3.5 pl-[70px] pr-4 pt-0.5 [scrollbar-width:none]">
      <button type="button" aria-pressed={!some.length} onClick={() => set([])} className={pill(!some.length)}>All</button>
      {l.types.map((t) => <button key={t.id} type="button" aria-pressed={some.includes(t.id)} onClick={() => set(flip(some, t.id))} className={pill(some.includes(t.id))}>{t.name}</button>)}
    </div>
  );
}

function Ticks({ lists, city: here }: { lists: StartList[]; city: City | null }) {
  const d = useDraft(), [other, setOther] = useState<City | null>(null);
  const [pick, setPick] = useState(lists[0].id);
  const list = lists.find((l) => l.id === pick) ?? lists[0];
  return (
    <>
      <Title>What did you do before?</Title>
      {lists.length > 1 && (
        <div role="group" aria-label="Your lists" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]">
          {lists.map((l) => {
            const n = Object.values(d.ticks).filter((x) => x === l.id).length;
            return <button key={l.id} type="button" aria-pressed={l === list} onClick={() => setPick(l.id)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-[15px] font-medium ${l === list ? "border-ink bg-ink text-bg" : "border-edge bg-pill"}`}>{l.name}{n > 0 && <span className="tabular-nums opacity-70">{n}</span>}</button>;
          })}
        </div>
      )}
      <Things key={list.id} list={list} city={other ?? here} chosen={other} onCity={setOther} />
    </>
  );
}

// What was read already, so going back and forth between lists doesn't wait again.
const kept = new Map<string, StartThings>();

function Things({ list, ...where }: { list: StartList } & Where) {
  const d = useDraft();
  const [q, setQ] = useState(""), [all, setAll] = useState(false), [again, setAgain] = useState(0);
  const [got, setGot] = useState<{ key: string; data: StartThings | null } | null>(null);
  const long = list.total > 500, find = plain(q.trim()), key = long ? `${list.slug}?${find}` : list.slug;
  const idle = long && find.length < 2;
  const data = kept.get(key) ?? (got?.key === key ? got.data : undefined);
  useEffect(() => {
    if (idle || kept.has(key)) return;
    let gone = false;
    const t = setTimeout(async () => {
      const r = await startThings(list.slug, long ? find : "").catch(() => null);
      if (r) kept.set(key, r);
      if (!gone) setGot({ key, data: r });
    }, long ? 250 : 0);
    return () => { gone = true; clearTimeout(t); };
  }, [key, idle, long, find, list.slug, again]);
  const found = (data?.rows ?? []).filter((r) => long || !find || plain(`${r.name} ${r.place ?? ""}`).includes(find));
  const rows = long || find || all ? found : found.slice(0, FEW_THINGS);
  const tick = (id: string) => {
    const ticks = { ...d.ticks };
    if (ticks[id]) delete ticks[id]; else ticks[id] = list.id;
    change({ ticks });
  };
  // On a list of films, books, series, games or artists the search finds every one we know (Alex, 28 Dec 2026).
  const names = list.categoryKey === "artist" || TITLES.includes(list.categoryKey ?? ""), more = useTitles(names ? q.trim() : "", list.categoryKey === "artist");
  const others = (more.rows ?? []).filter((t) => !rows.some((r) => r.id === t.id)), mine = !find ? Object.entries(d.titles).filter(([id]) => d.ticks[id] === list.id && !rows.some((r) => r.id === id)).map(([id, t]) => ({ id, ...t })) : [];
  const tickTitle = ({ id, ...t }: StartTitle & { id: string }) => { if (!d.ticks[id]) change({ titles: { ...d.titles, [id]: t } }); tick(id); };
  return (
    <section aria-label={list.name} className="mt-4">
      <label className="flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 focus-within:border-acc">
        <MagnifyingGlass size={20} className="shrink-0 text-mut" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" enterKeyHint="search" placeholder={long && !list.catalogue ? `Search ${list.total.toLocaleString("en")} ${plural(list.categoryKey, 2)}` : `Search in ${list.name}`}
          aria-label={`Search in ${list.name}`} className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-mut" />
      </label>
      {mine.length > 0 && <Titles rows={mine} on={d.ticks} tick={tickTitle} />}
      {idle ? <First list={list} {...where} on={d.ticks} tick={tick} />
        : data === undefined ? <div className="mt-3 h-64 animate-pulse rounded-card bg-card/60" role="status" aria-label="Loading" />
        : data === null ? <p className={`${CARD} mt-3 flex items-center justify-between gap-3 px-4 py-2 text-[15px] text-mut`}>This list didn&rsquo;t load.<button type="button" onClick={() => { setGot(null); setAgain(again + 1); }} className="min-h-11 font-medium text-acc">Try again</button></p>
        : !rows.length ? (more.busy || others.length ? null : <p className="px-1 py-5 text-[15px] text-mut">Nothing found with that name.</p>) : (
          <>
          {others.length > 0 && <h2 className="heading mb-2 mt-5">{list.name}</h2>}
          <ul className={`${CARD} mt-3`}>
            {rows.map((r) => <li key={r.id} className="border-b border-line last:border-b-0"><TickRow code={r.country} name={r.name} sub={[r.place, r.year].filter(Boolean).join(", ")} on={!!d.ticks[r.id]} onTap={() => tick(r.id)} /></li>)}
            {rows.length < found.length && <li><button type="button" onClick={() => setAll(true)} className="flex min-h-[52px] w-full items-center justify-between px-4 font-medium text-acc focus-visible:-outline-offset-2">Show all {found.length}<CaretDown size={16} className="text-mut" aria-hidden /></button></li>}
          </ul>
          </>
        )}
      {more.busy && !rows.length && <div className="mt-3 h-40 animate-pulse rounded-card bg-card/60" role="status" aria-label="Loading" />}
      {[...new Set([list.categoryKey ?? "", ...TITLES, "artist"])].map((kind) => {
        const some = others.filter((t) => t.type === kind);
        return some.length > 0 && <Fragment key={kind}><h2 className="heading mb-2 mt-5">{headingName(kind)}</h2><Titles rows={some} on={d.ticks} tick={tickTitle} /></Fragment>;
      })}
      {more.failed && <p role="status" className="px-1 py-3 text-[15px] text-mut">Searching all of them didn&rsquo;t work. Try again in a minute.</p>}
    </section>
  );
}
type Where = { city: City | null; /** The city they picked themselves. */ chosen: City | null; onCity: (c: City | null) => void };
const firsts = new Map<string, StartFirst>();
/** A long list before somebody types: what is in their city, then what everybody knows (Alex, 29 Dec 2026). */
function First({ list, city, chosen, onCity, on, tick }: { list: StartList; on: Record<string, string>; tick: (id: string) => void } & Where) {
  const key = `${list.slug} ${city?.id ?? ""}`, [got, setGot] = useState<{ key: string; data: StartFirst | null } | null>(null), [again, setAgain] = useState(0);
  const [open, setOpen] = useState<string[]>([]), [picking, setPicking] = useState(false), spot = useSyncExternalStore(onSpot, spotState, noSpotState), [asked, setAsked] = useState(false), [lost, setLost] = useState(false);
  const data = firsts.get(key) ?? (got?.key === key ? got.data : undefined);
  useEffect(() => {
    if (firsts.has(key)) return;
    let gone = false;
    startFirst(list.slug, city?.id ?? null).catch(() => null).then((r) => { if (r) firsts.set(key, r); if (!gone) setGot({ key, data: r }); });
    return () => { gone = true; };
  }, [key, list.slug, city?.id, again]);
  // After a tap on "near me": the server turns the spot into a city, and the page comes again with it.
  useEffect(() => { if (asked && spot.at) locate(spot.at.lat, spot.at.lng).catch(() => null).then((r) => setLost(!r?.city)); }, [asked, spot.at]);
  if (data === undefined) return <div className="mt-5 h-80 animate-pulse rounded-card bg-card/60" role="status" aria-label="Loading" />;
  if (data === null) return <p className={`${CARD} mt-3 flex items-center justify-between gap-3 px-4 py-2 text-[15px] text-mut`}>This list didn&rsquo;t load.<button type="button" onClick={() => { setGot(null); setAgain(again + 1); }} className="min-h-11 font-medium text-acc">Try again</button></p>;
  const { near, wider } = data, all = (k: string) => open.includes(`${key} ${k}`), show = (k: string) => setOpen([...open, `${key} ${k}`]);
  const few = near && !all("near") ? near.rows.slice(0, FEW_FIRST) : near?.rows ?? [], rest = wider?.rows.filter((r) => !near?.rows.some((x) => x.id === r.id)) ?? [];
  const there = new Set([...(near?.rows ?? []), ...(all("wider") ? rest : [])].map((r) => r.id)), known = data.known.filter((r) => !there.has(r.id));
  const nearMe = () => { setPicking(false); onCity(null); if (!city || chosen) { setAsked(true); findSpot(); } };
  const rows = (some: StartThing[], sub: (r: StartThing) => string | null, flag: boolean, more: { label: string; onTap: () => void } | null) => (
    <ul className={CARD}>
      {some.map((r) => <li key={r.id} className="border-b border-line last:border-b-0"><TickRow code={flag ? r.country : null} name={r.name} sub={sub(r)} on={!!on[r.id]} onTap={() => tick(r.id)} /></li>)}
      {more && <li><button type="button" onClick={more.onTap} className="flex min-h-[52px] w-full items-center justify-between px-4 text-left font-medium text-acc focus-visible:-outline-offset-2">{more.label}<CaretDown size={16} className="shrink-0 text-mut" aria-hidden /></button></li>}
    </ul>
  );
  const named = (p: StartPlace) => (p.name ? `in ${inWords(p.name)}` : `around ${city?.name ?? "here"}`), placeOf = (r: StartThing) => (r.place === near?.name ? null : r.place);
  const further = rest.length > 0 && !all("wider") ? { label: `Show more ${named(wider!)}`, onTap: () => show("wider") } : null;
  return (
    <>
      {data.places && (city
        ? <h2 className="heading mt-3"><button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)} className="inline-flex min-h-11 max-w-full items-center gap-1.5 px-1 text-left">
            <span className="min-w-0 truncate">{near ? `I${named(near).slice(1)}` : `Nothing in ${city.name}`}</span><CaretDown size={18} className={`shrink-0 text-mut ${picking ? "rotate-180" : ""}`} aria-hidden /><span className="sr-only">, choose another city</span></button></h2>
        : <div className="mt-2 flex flex-wrap items-center gap-x-5">
            <button type="button" disabled={spot.looking} onClick={nearMe} className="inline-flex min-h-11 items-center gap-1.5 px-1 font-medium text-acc disabled:opacity-60"><MapPin size={18} weight="fill" aria-hidden />{spot.looking ? "Looking…" : "Show what is near me"}</button>
            <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)} className="inline-flex min-h-11 items-center gap-1 px-1 font-medium text-mut">Choose a city<CaretDown size={14} aria-hidden /></button>
          </div>)}
      {!city && (spot.failed || lost) && <p role="status" className="px-1 pb-1 text-[15px] text-mut">That didn&rsquo;t work. Choose a city instead.</p>}
      {picking && <Cities chosen={chosen} onPick={(c) => { if (c) { onCity(c); setPicking(false); } else nearMe(); }} />}
      {near && rows(few, near.city ? () => null : placeOf, false, near.rows.length > few.length ? { label: `Show more ${named(near)}`, onTap: () => show("near") } : further)}
      {!near && further && rows([], placeOf, false, further)}
      {all("wider") && rest.length > 0 && <><h2 className="heading mb-2 mt-6 px-1">{named(wider!).replace(/^./, (c) => c.toUpperCase())}</h2>{rows(rest, placeOf, false, null)}</>}
      {known.length > 0 && <>
        <h2 className="heading mb-2 mt-6 px-1">{there.size ? "Well known elsewhere" : "Well known"}</h2>
        {rows(all("known") ? known : known.slice(0, there.size ? FEW_FIRST : FEW_THINGS), placeOf, true, !all("known") && known.length > (there.size ? FEW_FIRST : FEW_THINGS) ? { label: "Show more", onTap: () => show("known") } : null)}
      </>}
      {!there.size && !known.length && !further && <p className="px-1 py-3 text-[15px] text-mut">{data.places ? "Type a name or a city" : "Type a name and tick what you know."}</p>}
    </>
  );
}
/** "Films", also for artists, whose category is called Concerts. */
const headingName = (kind: string) => { const t = plural(kind, 2); return t[0].toUpperCase() + t.slice(1); };

const titles = new Map<string, (StartTitle & { id: string })[]>();
/** Everything we know by these words, from three letters. */
function useTitles(q: string, artists: boolean) {
  const key = q.length >= 3 ? `${artists} ${plain(q)}` : "", [got, setGot] = useState<{ key: string; failed: boolean }>({ key: "", failed: false });
  useEffect(() => {
    if (!key || titles.has(key)) return;
    let gone = false;
    const t = setTimeout(async () => {
      const r = await startTitles(q, artists).catch(() => null);
      if (r) titles.set(key, r);
      if (!gone) setGot({ key, failed: !r });
    }, 300);
    return () => { gone = true; clearTimeout(t); };
  }, [key, q, artists]);
  const rows = key ? titles.get(key) : undefined;
  return { rows, busy: !!key && !rows && got.key !== key, failed: !!key && !rows && got.key === key && got.failed };
}
function Titles({ rows, on, tick }: { rows: (StartTitle & { id: string })[]; on: Record<string, string>; tick: (t: StartTitle & { id: string }) => void }) {
  return (
    <ul className={`${CARD} mt-3`}>
      {rows.map((t) => <li key={t.id} className="border-b border-line last:border-b-0"><TickRow name={t.name} sub={t.about} on={!!on[t.id]} onTap={() => tick(t)} /></li>)}
    </ul>
  );
}
