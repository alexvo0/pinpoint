"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DotsSixVertical, Plus, X } from "@phosphor-icons/react";
import { makeList, sameList, typeNamed } from "@/app/own-list-actions";
import type { ListLook } from "@/lib/categories";
import { askLine, guessCategory, guessKind, guessLook, kindLook, kindOf, KINDS, pickKey, type CategoryOption, type Heading, type Found, type NamedType, type Pick, type SameList, type Source } from "@/lib/own-lists";
import { AddThings, Line } from "@/components/make/add-things";
import { DRAG_MAX, shiftOf, useDrag } from "@/components/make/drag";
import { Advanced, CategorySelect, LookButton, ThemeChoice, TickWord, TotalChoice, UnderSelect, WhatIsIt, WhoSees } from "@/components/make/parts";
import { Beside, VisitPanel, visitText } from "@/components/make/visit-panel";
import { listHref } from "@/lib/list-parts";
import { momentsLine } from "@/lib/log-lines";
import { Switch } from "@/components/switch";
import { LINE } from "@/components/through";
import { CategoryTile } from "@/components/icon";
import { showToast } from "@/components/toast";
import { followPart } from "@/components/way-sheet";

/** What we have already, when these things are nearly the same as a list of ours or a part of one. */
function useSame(ids: string[]): SameList | null {
  const key = ids.length >= 5 ? ids.join() : "";
  const [got, setGot] = useState<{ key: string; same: SameList | null }>({ key: "", same: null });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => sameList(key.split(",")).then((r) => { if (live) setGot({ key, same: r.ok ? r.data : null }); }, () => {}), 600);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  return key && got.key === key ? got.same : null;
}

/** "Ferrari cars": a type of one of our lists, from the name alone. */
function useNamed(name: string): NamedType | null {
  const key = name.trim().includes(" ") ? name.trim() : "";
  const [got, setGot] = useState<{ key: string; type: NamedType | null }>({ key: "", type: null });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => typeNamed(key).then((r) => { if (live) setGot({ key, type: r.ok ? r.data : null }); }, () => {}), 500);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  return key && got.key === key ? got.type : null;
}
/** We have that type already: look at it, or follow it from here. Making your own goes on below. */
function HaveIt({ type: t }: { type: NamedType }) {
  const [on, setOn] = useState(t.followed), [busy, start] = useTransition();
  const follow = () => start(async () => {
    const r = await followPart(t.list, t.part, "/make").catch(() => ({ ok: false, stopped: false }));
    if (!r.ok) return showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    if (r.stopped) return;
    setOn(true);
    showToast({ title: `You follow ${t.name}`, line: "It is on Home" });
  });
  return (
    <div className={`mt-4 ${LINE} pr-3`}>
      <Link href={listHref(t.slug, { id: t.part, fact: t.fact })} className="min-w-0 flex-1"><b className="block font-semibold">We have this already</b>
        <span className="text-sm">{t.name}, all {t.total.toLocaleString("en")}</span></Link>
      <button type="button" disabled={busy || on} onClick={follow} className="min-h-11 shrink-0 rounded-full bg-card px-4 text-sm font-semibold text-ink">{on ? "Following" : "Follow"}</button>
    </div>
  );
}
/** "Best K-pop artists": somebody's own pick, so what we know of it is offered to choose from. */
const PICKED = /\b(best|top|favou?rites?|my|beste|favoriete?)\b/i;
function PickFrom({ type: t, onPick }: { type: NamedType; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className={`mt-4 ${LINE} w-full pr-4 text-left`}>
      <span className="min-w-0 flex-1"><b className="block font-semibold">Choose from {t.name}</b>
        <span className="text-sm">We know {t.total.toLocaleString("en")}, those you logged come first</span></span>
      <span className="font-semibold">Choose</span>
    </button>
  );
}

const sourceHref = (s: Source) => {
  const q = new URLSearchParams({ ...(s.part && { part: s.part.id }), ...(s.fact && { fact: s.fact }) }).toString();
  return `/l/${s.slug}${q && `?${q}`}`;
};

export function MakeList({ options, headings, themes, start: first, source = null }: { options: CategoryOption[]; headings: Heading[]; themes: { key: string; name: string }[]; start: Found | null; source?: Source | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<Pick[]>(first ? [first] : []);
  // What the list is of: from its name or the things on it, until the maker says it.
  const [said, setSaid] = useState<string | null>(null);
  // The thing whose venue and date are being filled in.
  const [filling, setFilling] = useState<string | null>(null);
  // Follows the things on the list until the maker chooses one.
  const [chosen, setChosen] = useState<string | null>(null);
  const [own, setOwn] = useState<string[] | null>(null);
  const [under, setUnder] = useState<string | null>(null);
  const [about, setAbout] = useState("");
  const [ranked, setRanked] = useState(source !== null && !source.some);
  // The list to pick from, until they want to add anything else.
  const [from, setFrom] = useState(source);
  /** The word for a tick; empty is that of the category. */
  const [word, setWord] = useState("");
  const [picked, setLook] = useState<ListLook | null>(null);
  const [showTotal, setShowTotal] = useState<boolean | null>(null);
  const [details, setDetails] = useState<string[]>([]);
  const [pasting, setPasting] = useState(false);
  const [isPublic, setPublic] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const things = guessCategory(picks.flatMap((p) => p.type ?? []), options);
  const kind = said ?? guessKind(name) ?? (things !== "other" ? kindOf(things, options.find((o) => o.key === things)?.themes ?? []) : null);
  const what = KINDS.find((k) => k.key === kind);
  const category = chosen ?? options.find((o) => o.key === what?.category)?.key ?? things;
  const optionOf = (p: Pick) => options.find((o) => o.key === (p.type ?? category));
  // A list of its own kind of things has only a theme from what it is of.
  const themesNow = own ?? (category === "other" && !under ? what?.themes ?? null : null);
  const open = picks.find((p) => pickKey(p) === filling);
  const look = picked ?? guessLook(name, category);
  const same = useSame(picks.flatMap((p) => p.id ?? []));
  const named = useNamed(name);
  const on = new Set(picks.map(pickKey));

  const move = (from: number, to: number) => setPicks((old) => { const next = [...old]; next.splice(to, 0, ...next.splice(from, 1)); return next; });
  const { drag, grab } = useDrag(move);
  const drags = ranked && picks.length > 1 && picks.length <= DRAG_MAX;

  const save = () => start(async () => {
    setError(null);
    const r = await makeList({ name, category, picks, isPublic, details, ranked, fields: { description: about, themes: themesNow, icon: look.icon, hue: look.hue, tick_word: word || null, show_total: showTotal, under } }).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    showToast({ title: "Your list is ready", line: isPublic ? "It is in Explore now" : "Only you see it" });
    // Nothing left to ask when each thing has its date already.
    router.push(picks.length && !picks.every((p) => p.visits?.length) ? `/make/${r.data.id}/tick` : `/l/${r.data.slug}`);
    // The page can stay in memory after you leave it: the next list starts empty.
    setName(""); setPicks([]); setSaid(null); setFilling(null); setChosen(null); setPublic(false); setDetails([]); setShowTotal(null); setLook(null); setOwn(null); setUnder(null); setAbout(""); setWord(""); setRanked(source !== null && !source.some); setFrom(source);
  });

  return (
    <div className="desk:grid desk:grid-cols-[minmax(0,1fr)_360px] desk:items-start desk:gap-x-8">
    <div className="min-w-0">
      <Link href={source ? sourceHref(source) : "/explore"} aria-label="Close" className="-ml-3 -mt-2 inline-flex size-11 items-center justify-center rounded-full text-mut hover:bg-segb"><X size={22} aria-hidden /></Link>
      <div className="flex items-start gap-3.5">
      <LookButton category={category} look={look} onChange={setLook} />
      <div className="min-w-0 flex-1">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Name your list" aria-label="Name of your list" autoFocus={!source} autoComplete="off"
        className="w-full border-b border-cl bg-transparent pb-1 font-display text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] outline-none placeholder:text-mut focus-visible:border-acc focus-visible:outline-none" />
      <input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={500} placeholder="One line about it" aria-label="One line about it" autoComplete="off"
        className="min-h-11 w-full bg-transparent text-base text-mut outline-none placeholder:text-mut focus-visible:text-ink focus-visible:outline-none" />
      </div>
      </div>
      {!pasting && <div className="mt-2.5"><WhatIsIt kind={kind} category={options.find((o) => o.key === category)} details={details} onDetails={setDetails}
        onKind={(k) => { setSaid(k); setChosen(null); setOwn(null); }} /></div>}
      <div className="mt-3">
        <AddThings list={name} hint={what?.add} from={from} onLeave={() => setFrom(null)} has={(p) => on.has(pickKey(p))} pending={pending} onPaste={setPasting}
          onAdd={(more) => setPicks((old) => { const have = new Set(old.map(pickKey)); return [...old, ...more.filter((p) => !have.has(pickKey(p)) && have.add(pickKey(p)))]; })} />
      </div>
      {named && !same && !from && (PICKED.test(name) ? <PickFrom type={named} onPick={() => { setFrom({ list: named.list, slug: named.slug, name: named.name, part: null, fact: named.fact, some: false }); setRanked(true); }} /> : <HaveIt key={named.part} type={named} />)}
      {same && (
        <Link href={listHref(same.slug, same.part ? { id: same.part, fact: same.fact } : null)} className={`mt-4 ${LINE} pr-4`}>
          <span className="min-w-0 flex-1"><b className="block font-semibold">We have this already</b>
            <span className="text-sm">{same.own ?? <>{same.name}{same.part_name && ` in ${same.part_name}`}</>}, all {same.total.toLocaleString("en")}</span></span>
          <span className="font-semibold">Look</span>
        </Link>
      )}
      {picks.length > 0 && (
        <section className="mt-3" aria-labelledby="on-it">
          <h2 id="on-it" className="mb-1 text-sm font-medium text-mut">{picks.length} on your list</h2>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {picks.map((p, i) => (
              <li key={pickKey(p)} style={drags && (shiftOf(drag, i) || drag?.from === i) ? { transform: `translateY(${shiftOf(drag, i)}px)` } : undefined}
                className={`flex min-h-14 items-center gap-3 border-b border-line pr-1 last:border-b-0 ${filling === pickKey(p) ? "desk:bg-tint/50" : ""} ${drags ? "" : "pl-4"} ${drag?.from === i ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
                {drags ? (
                  <button type="button" onPointerDown={(e) => grab(e, i)} aria-label={`Move ${p.name}, number ${i + 1}. Use the arrow keys`}
                    onKeyDown={(e) => {
                      const to = i + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0);
                      if (to === i || to < 0 || to >= picks.length) return;
                      e.preventDefault(); move(i, to);
                    }}
                    className="-mr-2 flex min-h-14 shrink-0 cursor-grab touch-none select-none items-center gap-0.5 pl-2 pr-1 text-mut">
                    <DotsSixVertical size={20} weight="bold" aria-hidden /><span className="w-6 text-right text-sm tabular-nums">{i + 1}</span>
                  </button>
                ) : ranked && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{i + 1}</span>}
                <CategoryTile categoryKey={p.type ?? category} look={p.id === undefined && category === "other" ? kindLook(p.type ?? category, p.place?.kind) : null} size={32} />
                <span className="min-w-0 flex-1 py-2">
                {p.id === undefined ? <span className="block"><span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{p.name}</span><span className="block truncate text-sm text-mut">{p.place ? [p.place.address, p.place.city].filter(Boolean).join(", ") || "New, on the map" : askLine(optionOf(p), details) ? null : "New"}</span></span> : <Line p={p} inside bare={!!askLine(optionOf(p), details)} />}
                {((!from && askLine(optionOf(p), details)) || !!p.visits?.length) && (
                  <button type="button" onClick={() => setFilling(pickKey(p))} className={`relative inline-flex min-h-7 max-w-full items-center gap-1.5 text-left text-sm after:absolute after:-inset-y-2 after:inset-x-0 ${p.visits?.length ? "text-mut" : "font-medium text-acc"}`}>
                    {p.visits?.length ? <span className="truncate">{momentsLine(p.visits.map(visitText)) || "Logged"}</span> : <><Plus size={13} weight="bold" aria-hidden />{askLine(optionOf(p), details)}</>}
                  </button>
                )}
                </span>
                <button type="button" aria-label={`Take ${p.name} off`} onClick={() => setPicks((old) => old.filter((x) => pickKey(x) !== pickKey(p)))}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mut hover:bg-segb"><X size={18} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={pasting ? "hidden" : "mt-4 grid gap-3.5"}>
        <div>
          <WhoSees value={isPublic} onChange={setPublic} />
          {isPublic && <p className="mt-1 text-[13px] text-mut">It shows in Explore and in search, with your name behind the three dots.</p>}
        </div>
        <Advanced>
          <button type="button" role="switch" aria-checked={ranked} onClick={() => setRanked(!ranked)} className="flex min-h-10 w-full items-center gap-3 text-left">
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">Number the things</span>
              <span className="block text-[13px] text-mut">{ranked && picks.length > 1 && drags ? "Drag them into order above" : "For a ranking, such as a top 10"}</span></span><Switch on={ranked} />
          </button>
          <TickWord category={category} value={word} onChange={setWord} />
          <ThemeChoice themes={themes} category={headings.find((h) => h.key === under) ?? options.find((o) => o.key === category)} own={themesNow} onChange={setOwn} />
          <TotalChoice value={showTotal} onChange={setShowTotal} />
          <CategorySelect value={category} options={options} onChange={setChosen} />
          <UnderSelect value={under} kind={options.find((o) => o.key === category)} headings={headings} onChange={setUnder} />
        </Advanced>
        {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        <button type="button" onClick={save} disabled={pending || !name.trim() || (isPublic && !picks.length)} className="btn px-5 disabled:opacity-50">{pending ? "Making your list" : "Make this list"}</button>
      </div>
    </div>
    <div className="desk:sticky desk:top-24 desk:mt-12"><Beside /></div>
    {open && (
      <VisitPanel key={pickKey(open)} name={open.name} type={open.type ?? category} entityId={open.id ?? null} details={details} held={open.visits ?? []} onClose={() => setFilling(null)}
        onHeld={(visits) => setPicks((old) => old.map((p) => (pickKey(p) === pickKey(open) ? { ...p, visits } : p)))} />
    )}
    </div>
  );
}
