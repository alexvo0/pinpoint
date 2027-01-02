"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CaretDown, Check, DotsSixVertical, ListNumbers, Plus, SlidersHorizontal, X } from "@phosphor-icons/react";
import { catalogueNamed, importTo, undoImport } from "@/app/import-actions";
import { bringIn, changeVisual, makeList, sameList, typeNamed } from "@/app/own-list-actions";
import { askLine, guessCategory, guessDetails, guessKind, guessLook, guessWord, kindLook, kindOf, KINDS, MAX_NAMES, pickKey, sourceName, versionName, type CategoryOption, type Found, type NamedType, type Pick, type SameList, type Source } from "@/lib/own-lists";
import { AddThings, Line } from "@/components/make/add-things";
import { DRAG_MAX, shiftOf, useDrag } from "@/components/make/drag";
import { Ideas } from "@/components/make/ideas";
import { EveryoneSheet, ForEveryone } from "@/components/make/for-everyone";
import { KindPills, LookButton, SEES, seesText } from "@/components/make/parts";
import { Beside, useBeside, VisitPanel, visitText } from "@/components/make/visit-panel";
import { SetUp, type Setup } from "@/components/make/set-up";
import { WhichSheet } from "@/components/make/which-one";
import { Sheet } from "@/components/profile/sheet";
import { getDraft, keepDraft, type Draft } from "@/lib/list-draft";
import { listHref } from "@/lib/list-parts";
import type { LogInput } from "@/lib/log-input";
import { momentsLine } from "@/lib/log-lines";
import { LINE } from "@/components/through";
import { CategoryTile } from "@/components/icon";
import { countWord } from "@/lib/categories";
import { showToast } from "@/components/toast";
import { askWay, followList, followPart } from "@/components/way-sheet";
import type { OurList } from "@/lib/import-goes";
import { newKey } from "@/lib/waiting";
import { wayOptions, type Way } from "@/lib/ways";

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
/** "Musicals I've seen": that is our catalogue of them. */
function useCatalogue(name: string): OurList | null {
  const key = name.trim();
  const [got, setGot] = useState<{ key: string; list: OurList | null }>({ key: "", list: null });
  useEffect(() => {
    if (key.length < 4) return;
    let live = true;
    const t = setTimeout(() => catalogueNamed(key).then((list) => { if (live) setGot({ key, list }); }, () => {}), 500);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  return key && got.key === key ? got.list : null;
}
/** No list of your own is needed then: what stands here is logged there (Alex, 29 Dec 2026). */
function LogThere({ list, picks, onDone }: { list: OurList; picks: Pick[]; onDone: () => void }) {
  const router = useRouter(), [busy, start] = useTransition(), [key] = useState(newKey);
  const go = () => start(async () => {
    const ask = list.followed ? undefined : wayOptions(list.ways), way = list.followed ? ((list.way ?? null) as Way | null) : ask ? await askWay(list.ways!) : null;
    if (way === undefined) return;
    if (!picks.length) {
      const r = await followList(list.id, null, "/make").catch(() => ({ ok: false }));
      if (!r.ok) return showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    }
    for (let i = 0; i < picks.length; i += MAX_NAMES) {
      const r = await importTo(key, list.id, picks.slice(i, i + MAX_NAMES).map((p) => ({ id: p.id, name: p.name, type: p.type, place: p.id === undefined ? p.place : undefined, note: p.note, logs: p.visits?.length ? p.visits : [{ entityId: "", status: "logged" as const }] })), way, [], i + MAX_NAMES >= picks.length).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      if (!r.ok) return showToast({ title: "That didn\u2019t work", line: r.error });
    }
    router.push(`/l/${list.slug}`);
    if (picks.length) showToast({ title: `${picks.length.toLocaleString("en")} added`, stay: 12_000, action: { label: "Undo", run: () => void undoImport(key).then((u) => showToast({ title: u.ok ? "All of it is taken back" : "That didn\u2019t work" }), () => showToast({ title: "No connection", line: "Try again" })) } });
    onDone();
  });
  return (
    <div className={`mt-4 ${LINE} pr-3`}>
      <span className="min-w-0 flex-1"><b className="block font-semibold">Log these in {list.name}</b><span className="text-sm">No list of your own needed</span></span>
      <button type="button" disabled={busy} onClick={go} className="min-h-11 shrink-0 rounded-full bg-card px-4 text-sm font-semibold text-ink disabled:opacity-60">{busy ? "Adding" : "Yes"}</button>
    </div>
  );
}
/** "Best K-pop artists": somebody's own pick, so what we know of it is offered to choose from. */
const PICKED = /\b(best|top|favou?rites?|my|beste|favoriete?)\b/i;
function PickFrom({ type: t, onPick }: { type: NamedType; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className={`mt-4 ${LINE} w-full pr-4 text-left`}>
      <span className="min-w-0 flex-1"><b className="block font-semibold">Choose from {t.name}</b>
        <span className="text-sm">Those you logged come first</span></span>
      <span className="font-semibold">Choose</span>
    </button>
  );
}

const sourceHref = (s: Source) => {
  const q = new URLSearchParams({ ...(s.part && { part: s.part.id }), ...(s.fact && { fact: s.fact }) }).toString();
  return `/l/${s.slug}${q && `?${q}`}`;
};

type Props = { themes: { key: string; name: string }[]; options: CategoryOption[]; start: Found | null; source?: Source | null; /** What comes after /make in the address. */ at: string };
const never = () => () => {};

/** What was in the making comes back, also after the page was closed. */
export function MakeList(props: Props) {
  const here = useSyncExternalStore(never, () => true, () => false), [turn, setTurn] = useState(0);
  return <Form key={`${here} ${turn}`} {...props} draft={here && !turn ? draftOf(props.at) : null} again={() => { keepDraft(null); setTurn(turn + 1); }} />;
}
const draftOf = (at: string) => { const d = getDraft(); return d?.at === at ? d : null; };

/** More rows than this make a phone slow; the list itself shows them all. */
const SHOWN = 300;
const EMPTY: Setup = { look: { icon: null, hue: null }, about: "", details: [], numbers: false, order: "", total: null, sees: "private" };

function Form({ options, themes, start: first, source = null, at, draft, again }: Props & { draft: Draft | null; /** Starts over. */ again: () => void }) {
  const router = useRouter();
  const best = source !== null && !source.some;
  const [name, setName] = useState(draft?.name ?? (source ? versionName(sourceName({ name: source.name, part: source.part?.name ?? null, fact: source.fact }), source.some) : ""));
  const [picks, setPicks] = useState<Pick[]>(draft?.picks ?? (first ? [first] : []));
  // What the list is of: from its name or the things on it, until the maker says it.
  const [said, setSaid] = useState<string | null>(draft?.said ?? null);
  // Null: "Number them, as a top list?" is still open.
  const [ranked, setRanked] = useState<boolean | null>(draft ? draft.ranked : best ? true : null);
  const [settings, setSet] = useState<Setup>({ ...EMPTY, ...draft?.setup }), [asked, setAsked] = useState(!!draft?.setup?.details?.length);
  // The thing whose venue and date are being filled in, and the name that could be several things.
  const [filling, setFilling] = useState<string | null>(null), [which, setWhich] = useState<Pick | null>(null);
  // The list to pick from, until they want to add anything else.
  const [from, setFrom] = useState(source);
  const [pasting, setPasting] = useState(false), [typing, setTyping] = useState(false), [step, setStep] = useState(0), [who, setWho] = useState(false);
  // The name we looked for ideas with, when there were none: then we ask what it is of.
  const [blank, setBlank] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null), [pending, start] = useTransition();
  const things = guessCategory(picks.flatMap((p) => p.type ?? []), options);
  const kind = said ?? guessKind(name) ?? (things !== "other" ? kindOf(things, options.find((o) => o.key === things)?.themes ?? []) : null);
  const what = KINDS.find((k) => k.key === kind);
  const category = options.find((o) => o.key === what?.category)?.key ?? things, option = options.find((o) => o.key === category);
  // "Whiskies I tasted" asks for stars by itself, until they choose what it asks.
  const set = asked || category !== "other" ? settings : { ...settings, details: guessDetails(name) };
  const optionOf = (p: Pick) => options.find((o) => o.key === (p.type ?? category));
  // A list of its own kind of things has only a theme from what it is of.
  const themesNow = category === "other" ? what?.themes ?? null : null;
  const open = picks.find((p) => pickKey(p) === filling);
  const guess = guessLook(name, category), look = set.look.icon ? set.look : guess;
  const same = useSame(picks.flatMap((p) => p.id ?? []));
  const named = useNamed(source ? "" : name), there = useCatalogue(source ? "" : name);
  const on = new Set(picks.map(pickKey)), numbers = ranked === true, has = (p: Pick) => on.has(pickKey(p));
  // Nothing says what it is of: asked once, and it stays after an answer.
  const asks = !source && !pasting && (said !== null || (!kind && !guess.icon && blank !== null && blank === name.trim()));
  const tops = ranked === null && PICKED.test(name) && !/^my /i.test(name.trim()) && !pasting;

  // Kept a moment after each change. Nothing to keep yet is nothing kept.
  useEffect(() => {
    if (!name.trim() && !picks.length) return;
    const t = setTimeout(() => keepDraft({ at, name, picks, said, ranked, setup: settings }), 300);
    return () => clearTimeout(t);
  }, [at, name, picks, said, ranked, settings]);

  const add = (extra: Pick[]) => setPicks((old) => { const have = new Set(old.map(pickKey)); return [...old, ...extra.filter((p) => !have.has(pickKey(p)) && have.add(pickKey(p)))]; });
  // From a spreadsheet: what stands here already gets its dates and stars along.
  const bring = async (extra: Pick[]) => {
    setPicks((old) => {
      const all = new Map(old.map((p) => [pickKey(p), p]));
      for (const p of extra) { const had = all.get(pickKey(p)); all.set(pickKey(p), had ? { ...had, note: had.note ?? p.note, visits: [...(had.visits ?? []), ...(p.visits ?? [])] } : p); }
      return [...all.values()];
    });
    // Stars, the theatre and who came along are asked from then on, unless its things ask them already.
    const some = (test: (v: LogInput) => unknown, key: string) => extra.some((p) => p.visits?.some(test) && (key === "rating" || !optionOf(p)?.asks.some((a) => a.key === key)));
    const more = [some((v) => v.rating, "rating") && "rating", some((v) => v.fields?.venue, "venue") && "venue", some((v) => v.companions?.length, "companions") && "companions"].filter((k): k is string => !!k && !set.details.includes(k));
    if (more.length) change({ details: [...set.details, ...more] });
    return null;
  };
  const move = (a: number, b: number) => setPicks((old) => { const next = [...old]; next.splice(b, 0, ...next.splice(a, 1)); return next; });
  const { drag, grab } = useDrag(move);
  const drags = numbers && picks.length > 1 && picks.length <= DRAG_MAX;

  const beside = useBeside(), guessed = category === "other" ? guessWord(name) : null;
  const save = () => start(async () => {
    setError(null);
    // An empty list stays with you.
    const sees = picks.length ? set.sees : "private";
    const sent = picks.map((p) => ({ ...p, options: undefined }));
    const r = await makeList({ name, category, picks: sent.slice(0, MAX_NAMES), sees, details: set.details, /* The order they stand in, with or without numbers. */ ranked: !set.order,
      fields: { description: set.about, themes: set.themes ?? themesNow, icon: look.icon, hue: look.hue, tick_word: set.word ?? guessed, show_total: set.total, under: null, default_order: set.order || null, numbers } }).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) { setStep(0); return setError(r.error); }
    // The rest of a long spreadsheet comes after, in parts.
    let left = 0;
    for (let i = MAX_NAMES; i < sent.length && !left; i += MAX_NAMES) {
      const more = await bringIn(r.data.id, sent.slice(i, i + MAX_NAMES)).catch(() => ({ ok: false as const }));
      if (!more.ok) left = sent.length - i;
    }
    const paid = !set.paid || sees !== "public" || (await changeVisual(r.data.id, { paid: true }).catch(() => ({ ok: false as const }))).ok;
    if (!paid) showToast({ title: "“I’m paid” was not saved", line: "Switch it on under Edit" }); else if (left) showToast({ title: `${left.toLocaleString("en")} did not come along`, line: "Bring in the file again on the list" }); else showToast({ title: "Your list is ready", line: { private: "Only you see it", friends: "Your friends see it on your profile", public: "It is in Explore now" }[sees] });
    router.push(`/l/${r.data.slug}`);
    // The page can stay in memory after you leave it: the next list starts empty.
    again();
  });
  const [, seen, , Seen] = seesText(set.sees);
  const setup: Setup = { ...set, look, numbers };
  const change = (c: Partial<Setup>) => { const { numbers: num, ...rest } = c; if (num !== undefined) setRanked(num); if (c.details) setAsked(true); setSet((s) => ({ ...s, ...rest })); };

  const everyone = <ForEveryone value={setup} onChange={change} category={option} standard={themesNow ?? option?.themes ?? []} usual={guessed ?? countWord(category)} themes={themes} />;

  if (step) return <SetUp value={setup} onChange={change} category={option} categoryKey={category} step={step} onStep={setStep} onClose={() => setStep(0)} canOpen={picks.length > 0}
    done={!name.trim() ? "Give it a name" : pending ? "Making your list" : "Make the list"} pending={pending} onDone={() => (name.trim() ? save() : setStep(0))} />;
  return (
    <div className="desk:grid desk:grid-cols-[minmax(0,1fr)_360px] desk:items-start desk:gap-x-8 desk:not-has-[#beside>*]:mx-auto desk:not-has-[#beside>*]:max-w-2xl desk:not-has-[#beside>*]:grid-cols-1">
    <div className="min-w-0 pb-28">
      <div className="mb-2 flex items-center justify-between">
        <Link href={source ? sourceHref(source) : "/explore"} aria-label="Close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-edge bg-pill hover:bg-segb"><X size={20} aria-hidden /></Link>
        {(picks.length > 0 || (!source && name.trim())) && <button type="button" onClick={again} className="-mr-2 min-h-11 px-2 text-[15px] font-medium text-mut">Start over</button>}
      </div>
      <div className="flex items-center gap-3.5">
        <LookButton category={category} look={look} onChange={(l) => change({ look: l })} />
        <textarea rows={1} value={name} onChange={(e) => setName(e.target.value.replace(/\n/g, " "))} maxLength={120} placeholder="Name your list" aria-label="Name of your list" autoFocus={!source && !draft} autoComplete="off"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          className="min-w-0 flex-1 resize-none rounded-none border-b border-cl bg-transparent pb-1 font-display text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] outline-none [field-sizing:content] placeholder:text-mut focus-visible:border-acc focus-visible:outline-none" />
      </div>
      {there && !typing && !pasting && <LogThere key={there.id} list={there} picks={picks} onDone={again} />}
      {tops && (
        <div className="mt-4 flex items-center gap-2.5 rounded-tabs bg-tint py-1.5 pl-3.5 pr-1.5 text-tk">
          <ListNumbers size={21} className="shrink-0" aria-hidden /><span className="min-w-0 flex-1 text-[15px] font-medium">Number them, as a top list?</span>
          <span className="flex shrink-0 rounded-full bg-segb p-0.5"><button type="button" onClick={() => setRanked(true)} className="tap-tall relative min-h-9 rounded-full bg-sel px-4 text-sm font-semibold text-ink shadow-sm">Yes</button>
          <button type="button" onClick={() => setRanked(false)} className="tap-tall relative min-h-9 rounded-full px-4 text-sm font-semibold text-mut">No</button>
          </span>
        </div>
      )}
      {asks && <div className="mt-4"><KindPills kind={kind} onKind={setSaid} /></div>}
      <div className="mt-4">
        <AddThings list={name} kind={category} hint={what?.add} from={from} onLeave={() => setFrom(null)} has={has} pending={pending} onPaste={setPasting} onTyping={setTyping} onAdd={add} onBring={bring} goes={source ? undefined : { typed: name, onOwn: true, own: picks.length > 0, onDone: again }} />
      </div>
      {named && !same && !from && (PICKED.test(name) ? <PickFrom type={named} onPick={() => { setFrom({ list: named.list, slug: named.slug, name: named.name, part: null, fact: named.fact, some: false }); setRanked(true); }} /> : <HaveIt key={named.part} type={named} />)}
      {same && !source && !there && (
        <Link href={listHref(same.slug, same.part ? { id: same.part, fact: same.fact } : null)} className={`mt-4 ${LINE} pr-4`}>
          <span className="min-w-0 flex-1"><b className="block font-semibold">We have this already</b>
            <span className="text-sm">{same.own ?? <>{same.name}{same.part_name && ` in ${same.part_name}`}</>}, all {same.total.toLocaleString("en")}</span></span>
          <span className="font-semibold">Look</span>
        </Link>
      )}
      {!from && !typing && <Ideas name={name} has={has} onAdd={(p) => add([p])} show={picks.length ? 3 : 4} pending={pending} onLooked={(k, count) => setBlank(count ? null : k)} />}
      {picks.length > 0 && (
        <section className="mt-4" aria-labelledby="on-it">
          <h2 id="on-it" className="mb-1 heading">{picks.length.toLocaleString("en")} on your list</h2>
          <ul className="overflow-hidden rounded-card border border-edge bg-card">
            {picks.slice(0, SHOWN).map((p, i) => (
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
                ) : numbers && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{i + 1}</span>}
                <CategoryTile categoryKey={p.type ?? category} look={p.id === undefined && category === "other" ? kindLook(p.type ?? category, p.place?.kind) : null} size={32} />
                <span className="min-w-0 flex-1 py-2">
                {p.id === undefined ? <span className="block"><span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{p.name}</span><span className="block truncate text-sm text-mut">{p.which ? null : p.place ? [p.place.address, p.place.city].filter(Boolean).join(", ") || "New, on the map" : askLine(optionOf(p), set.details) ? null : "Your own words"}</span></span> : <Line p={p} inside bare={!!askLine(optionOf(p), set.details)} />}
                {p.which ? <button type="button" onClick={() => setWhich(p)} className="tap-tall relative block text-sm font-medium text-acc">Which one?</button> : ((!from && askLine(optionOf(p), set.details)) || !!p.visits?.length) && (
                  <button type="button" onClick={() => setFilling(pickKey(p))} className={`relative inline-flex min-h-7 max-w-full items-center gap-1.5 text-left text-sm after:absolute after:-inset-y-2 after:inset-x-0 ${p.visits?.length ? "text-mut" : "font-medium text-acc"}`}>
                    {p.visits?.length ? <span className="truncate">{momentsLine(p.visits.map(visitText)) || "Logged"}</span> : <><Plus size={13} weight="bold" aria-hidden />{askLine(optionOf(p), set.details)}</>}
                  </button>
                )}
                </span>
                <button type="button" aria-label={`Take ${p.name} off`} onClick={() => setPicks((old) => old.filter((x) => pickKey(x) !== pickKey(p)))}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-tile text-mut hover:bg-segb"><X size={18} aria-hidden /></button>
              </li>
            ))}
            {picks.length > SHOWN && <li className="px-4 py-3 text-sm text-mut">And {(picks.length - SHOWN).toLocaleString("en")} more</li>}
          </ul>
        </section>
      )}
      {!pasting && picks.length > 0 && <button type="button" onClick={() => setStep(1)} className="mx-auto mt-4 flex min-h-11 items-center gap-1.5 px-3 text-[15px] font-medium text-acc"><SlidersHorizontal size={18} aria-hidden />Set up step by step</button>}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-bad">{error}</p>}
    </div>
    <div className="desk:sticky desk:top-6 desk:mt-12"><Beside /></div>
    {!pasting && (
      <div className="glass mid fixed inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[640px] items-center gap-1 rounded-full p-1.5">
        <button type="button" onClick={() => setWho(true)} aria-label={`Who sees it: ${seen}`} className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold"><Seen size={18} aria-hidden />{seen}<CaretDown size={13} aria-hidden /></button>
        <button type="button" onClick={save} disabled={pending || !name.trim()} className="btn min-h-12 flex-1 rounded-full! disabled:opacity-50">{pending ? "Making your list" : "Make the list"}</button>
      </div>
    )}
    {who && set.sees === "public" && !beside ? <EveryoneSheet sees={set.sees} onSees={(sees) => change({ sees })} onClose={() => setWho(false)}>{everyone}</EveryoneSheet> : who && (
      <Sheet title="Who sees it" onClose={() => setWho(false)}>
        <ul role="radiogroup" aria-label="Who sees it" className="overflow-hidden rounded-card border border-edge bg-card">
          {SEES.map(([v, t, line, Icon]) => (
            <li key={v} className="border-b border-line last:border-b-0"><button type="button" role="radio" aria-checked={set.sees === v} onClick={() => { change({ sees: v }); if (v !== "public" || beside) setWho(false); }} className="flex min-h-[64px] w-full items-center gap-3.5 px-4 text-left hover:bg-bg focus-visible:-outline-offset-2">
              <Icon size={22} className="shrink-0 text-mut" aria-hidden /><span className="flex-1"><span className="block font-medium">{t}</span><span className="block text-sm text-mut">{line}</span></span>{set.sees === v && <Check size={20} weight="bold" className="text-tk" aria-hidden />}</button></li>
          ))}
        </ul>
      </Sheet>
    )}
    {beside && !open && set.sees === "public" && createPortal(<section aria-label="For everyone" className="rounded-card bg-[var(--fill)] p-5"><h2 className="mb-3 font-display text-2xl font-semibold tracking-[-0.03em]">For everyone</h2>{everyone}</section>, beside)}
    {which && <WhichSheet name={which.name} options={which.options} onClose={() => setWhich(null)} onPick={(f) => {
      setPicks((old) => old.map((p) => (pickKey(p) !== pickKey(which) ? p : f ? { ...f, note: p.note, visits: p.visits } : { ...p, which: undefined, options: undefined })).filter((p, i, all) => all.findIndex((x) => pickKey(x) === pickKey(p)) === i));
      setWhich(null);
    }} />}
    {open && (
      <VisitPanel key={pickKey(open)} name={open.name} type={open.type ?? category} entityId={open.id ?? null} details={set.details} held={open.visits ?? []} onClose={() => setFilling(null)}
        onHeld={(visits) => setPicks((old) => old.map((p) => (pickKey(p) === pickKey(open) ? { ...p, visits } : p)))} />
    )}
    </div>
  );
}
