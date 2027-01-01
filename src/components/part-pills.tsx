"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CaretDown, Check, MagnifyingGlass, SlidersHorizontal, X } from "@phosphor-icons/react";
import { setPartFollow } from "@/app/actions";
import { findParts, partsBelow } from "@/app/part-actions";
import { TOTAL_UP_TO, isShort } from "@/lib/total";
import { PieceBadge } from "@/components/badge";
import { useHref } from "@/components/list-controls";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { followPart } from "@/components/way-sheet";
import type { Way } from "@/lib/ways";
import { factTitle, followedName, listHref, someHaveNone, typeItems, type FactParts, type InsideList, type PartChoices, type PartItem, type TopList } from "@/lib/list-parts";

const HOLD = 450, MANY = 8;
const count = (n: number) => n.toLocaleString("en");

/**
 * The parts of a list as filters: two or three that fit you, what you chose, and "More" for all of them, by place and by
 * type (indoor or outdoor, the make of a car). The choice lives in the address (`?part=` and `?fact=`) and the two combine. Tap a chosen one again to
 * let go. Holding one (or a right click, or Shift and Enter) follows that part, or stops it.
 */
export function PartPills({ listId, listName, slug, followed, whole, signedIn, places, facts, fact: factNow, top, topLists, inside, onHome: now }: {
  /** Smaller lists inside this one, each with a page of its own. */ inside: InsideList[];
  /** The best of these per city, each a list of its own. */ topLists: TopList[];
  listId: string; listName: string; slug: string; followed: boolean; /** You follow the whole list, not only parts of it. */ whole: boolean; signedIn: boolean;
  places: PartChoices | null; facts: FactParts | null; fact: string | null; /** The types to show first, by id. */ top: string[]; onHome: string[];
}) {
  const href = useHref();
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [part, setPart] = useOptimistic(places?.chosen ?? null);
  const [fact, setFact] = useOptimistic(factNow);
  const [onHome, setMine] = useOptimistic(now, (some, { id, on }: { id: string; on: boolean }) => (on ? [...some, id] : some.filter((x) => x !== id)));
  const [open, setOpen] = useState(false), [asks, setAsks] = useState<"type" | "series" | null>(null);
  const top1 = part && topLists.find((t) => t.cityId === part.id);

  const follow = (p: PartItem, on: boolean, position: number | null = null, way?: Way | null) => start(async () => {
    setMine({ id: p.id, on });
    const r = await (on && position === null ? followPart(listId, p.id, path) : setPartFollow(listId, p.id, on, path, position, way)).catch(() => ({ ok: false, position: null, way: null, stopped: false }));
    if (!r.ok) return showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    if (position !== null || ("stopped" in r && r.stopped)) return;
    const said = followedName(listName, [p]);
    showToast({
      title: on ? (followed && whole ? `${said} is on Home` : `You follow ${said}`) : followed && whole ? `${said} is off Home` : `You don\u2019t follow ${said} any more`,
      action: { label: "Undo", run: () => follow(p, !on, r.position ?? -1, r.way) },
    });
  });
  // On Home the list itself must be in the address too, or the first row opens.
  const go = (change: Record<string, string | null>) => router.replace(href({ ...change, all: null, ...(path === "/" ? { l: slug } : {}) }), { scroll: false });
  const choosePart = (p: PartItem | null) => start(() => { setPart(p); go({ part: p?.id ?? null }); });
  const chooseFact = (f: string | null) => start(() => { setFact(f); go({ fact: f }); });

  const hrefOf = (t: { slug: string }) => (path === "/" ? `/?l=${t.slug}` : listHref(t.slug));
  const mine = (p: PartItem) => onHome.includes(p.id);
  const canHold = (p: PartItem) => signedIn && (mine(p) || !!p.own || (!!places?.kinds.includes(p.kind) && p.members >= 10 && (!places.total || p.members < places.total)));
  // The message with Undo stands on the page, so the pop-up goes.
  const press = useHold((p: PartItem) => { setOpen(false); follow(p, !mine(p)); });

  const types = typeItems(facts);
  // Suggestions keep their place when you tap one; what you chose elsewhere comes first.
  const pills = places ? part && !places.pills.some((p) => p.id === part.id) ? [part, ...places.pills.slice(0, 2)] : [...places.pills] : [];
  // With its Top list in front of it, the chosen city comes right behind that, so both are on screen.
  if (top1) pills.sort((a, b) => Number(b.id === part.id) - Number(a.id === part.id));
  const firstTypes = places ? [] : top.flatMap((id) => types.find((t) => t.id === id) ?? []), chosen = types.find((t) => t.fact === fact);
  const typePills = chosen && !firstTypes.includes(chosen) ? [chosen, ...firstTypes.slice(0, 2)] : firstTypes;
  // Types that only filter stand behind one pill of their own when there are smaller lists too, or very many of them: "Distance" on Runs (Alex, 30 Dec 2026), "Ski area". Always "Stars" on restaurants.
  const filter = !part && !chosen && (inside.length > 0 || types.length > MANY || facts?.facts[0]?.key === "michelin") && !typePills.length && facts?.facts.length === 1 && types.length > 1 && types.every((t) => !t.own) ? facts.facts[0] : null;
  // Several series (Monuments, WorldTour) stand together behind a pill of their own, before the ones in sight (Alex, 30 Dec 2026).
  const series = !part && !fact && inside.length > 2 && inside.filter((l) => l.series).length > 1;
  const known = facts?.facts.find((f) => fact?.startsWith(`${f.key}:`));

  const look = (on: boolean) => `tap-tall inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors ${on ? "border-ink bg-ink text-bg" : "border-edge bg-pill text-ink hover:bg-segb"}`;
  const cross = <X size={13} weight="bold" aria-hidden />;
  return (
    <div className="mt-3" aria-busy={pending}>
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Parts of this list" className="-my-1 -ml-4 flex min-w-0 gap-2 overflow-x-auto py-1 pl-4 pr-4 [mask-image:linear-gradient(to_left,transparent,#000_16px)] [scrollbar-width:none] desk:ml-0 desk:px-0 desk:[mask-image:none]">
          {/* With a city chosen: the best of them there, a list of its own. */}
          {top1 && !fact && <Link href={hrefOf(top1)} className={look(false)}>Top {count(top1.total)}</Link>}
          {filter && <button type="button" aria-haspopup="dialog" onClick={() => setAsks("type")} className={look(false)}>{factTitle(filter.key)}<CaretDown size={12} weight="bold" aria-hidden /></button>}
          {series && <button type="button" aria-haspopup="dialog" onClick={() => setAsks("series")} className={look(false)}>Series<CaretDown size={12} weight="bold" aria-hidden /></button>}
          {/* Up to three lists inside this one. A short one shows its badge once you began. */}
          {!part && !fact && inside.slice(0, filter ? 2 : 3).map((l) => (
            <Link key={l.id} href={hrefOf(l)} className={`${look(false)} ${l.done && isShort(l, l.rule) ? "pl-1.5" : ""}`}>
              {l.done > 0 && isShort(l, l.rule) && <PieceBadge done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} size={30} />}{l.name}
            </Link>
          ))}
          {typePills.map((t) => {
            const on = t === chosen;
            return (
              <button key={t.id} type="button" aria-pressed={on} {...press(t, canHold(t), () => chooseFact(on ? null : t.fact!))} className={`select-none [-webkit-touch-callout:none] ${look(on)}`}>
                {t.name}{mine(t) && <Following on={on} />}{on && cross}
              </button>
            );
          })}
          {pills.map((p) => {
            const on = part?.id === p.id;
            return (
              <button key={p.id} type="button" aria-pressed={on} {...press(p, canHold(p), () => choosePart(on ? null : p))} className={`select-none [-webkit-touch-callout:none] ${look(on)}`}>
                {p.name}{mine(p) && <Following on={on} />}{on && cross}
              </button>
            );
          })}
        </div>
        {(places || types.length > 3 || inside.length > (filter ? 2 : 3)) && (
          <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`${look(false)} ml-auto desk:ml-0`}><SlidersHorizontal size={16} aria-hidden className="hidden desk:block" />More</button>
        )}
      </div>
      {known && facts && !someHaveNone(known.key) && known.known < facts.total && (
        <p className="mt-1.5 text-sm text-mut">Known for {count(known.known)} of {count(facts.total)}</p>
      )}
      {known?.thin && !someHaveNone(known.key) && <p className="mt-1.5 text-sm text-mut">{factTitle(known.key)} is still missing for most. <button type="button" onClick={() => chooseFact(null)} className="font-medium text-acc">Show all</button></p>}
      {asks === "series" && series && <Sheet title="Series" onClose={() => setAsks(null)}><div className="pb-2"><InsideRows inside={inside} hrefOf={hrefOf} /></div></Sheet>}
      {asks === "type" && filter && (
        <Sheet title={factTitle(filter.key)} onClose={() => setAsks(null)}>
          <OneType fact={filter} onPick={chooseFact} />
        </Sheet>
      )}
      {open && (
        <AllParts inside={inside} hrefOf={hrefOf} listId={listId} places={places} facts={facts} part={part} fact={fact} mine={mine} press={press} canHold={canHold}
          onPart={choosePart} onFact={chooseFact} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}

const HINT = "Hold one to follow only that part.";
const Following = ({ on }: { on?: boolean }) => <><Check size={13} weight="bold" className={on ? "" : "text-acc"} aria-hidden /><span className="sr-only">, you follow this</span></>;

type Press = ReturnType<typeof useHold>;
/** A tap and a long press on one button. The menu a long press opens on Android stays away. */
function useHold(onHold: (p: PartItem) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), held = useRef(false);
  const letGo = () => { if (timer.current) clearTimeout(timer.current); };
  const hold = (p: PartItem) => { held.current = true; navigator.vibrate?.(10); onHold(p); };
  return (p: PartItem, can: boolean, onTap: () => void) => ({
    "aria-keyshortcuts": can ? "Shift+Enter" : undefined,
    onPointerDown: (e: React.PointerEvent) => { held.current = false; if (can && e.button === 0) timer.current = setTimeout(() => hold(p), HOLD); },
    onPointerUp: letGo, onPointerLeave: letGo, onPointerCancel: letGo,
    onContextMenu: (e: React.MouseEvent) => { if (!can) return; e.preventDefault(); letGo(); if (!held.current) hold(p); },
    onKeyDown: (e: React.KeyboardEvent) => { held.current = false; if (can && e.shiftKey && e.key === "Enter") { e.preventDefault(); hold(p); } },
    onClick: () => { if (!held.current) onTap(); held.current = false; },
  });
}

/** Every part, in a pop-up: the types as pills, the places as rows that open (continent, country, US state, city), and a search. */
function AllParts({ inside, hrefOf, listId, places, facts, part, fact, mine, press, canHold, onPart, onFact, onClose }: {
  inside: InsideList[]; hrefOf: (l: InsideList) => string; listId: string; places: PartChoices | null; facts: FactParts | null; part: PartItem | null; fact: string | null;
  mine: (p: PartItem) => boolean; press: Press; canHold: (p: PartItem) => boolean;
  onPart: (p: PartItem | null) => void; onFact: (f: string | null) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; parts: PartItem[] | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const term = q.trim(), searching = term.length > 1;
  useEffect(() => {
    if (term.length < 2) return;
    let old = false;
    const t = setTimeout(() => findParts(listId, term).catch(() => null).then((parts) => { if (!old) setFound({ q: term, parts }); }), 250);
    return () => { old = true; clearTimeout(t); };
  }, [listId, term]);

  const done = () => box.current?.closest("dialog")?.close();
  const row = (p: PartItem) => (
    <PlaceRow key={p.id} listId={listId} p={p} depth={0} flat={searching} chosen={part?.id ?? null} mine={mine} press={press} canHold={canHold} onPick={(x) => { onPart(x); done(); }} />
  );
  const head = "mb-2 pl-1 text-sm font-semibold text-mut";
  const holdable = !!places?.top.some(canHold) || typeItems(facts).some(canHold);
  return (
    <Sheet title="Filter this list" onClose={onClose}>
      <div ref={box} className="space-y-5 pb-2">
        {inside.length > 0 && (
          <section aria-label="Lists">
            <h3 className={head}>Lists</h3>
            <InsideRows inside={inside} hrefOf={hrefOf} />
          </section>
        )}
        {facts?.facts.map((f) => <Types key={f.key} fact={f} total={facts.total} chosen={fact} mine={mine} press={press} canHold={canHold} onPick={(t) => { onFact(t); done(); }} />)}
        {!places && holdable && <p className="pl-1 text-sm text-mut">{HINT}</p>}
        {places && (
          <section aria-label="Place">
            <h3 className={head}>Place</h3>
            <label className="flex min-h-11 items-center gap-2 rounded-full border border-edge bg-pill px-3 text-mut focus-within:border-acc">
              <MagnifyingGlass size={19} aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="City, country or continent" aria-label="Find a city, country or continent" autoComplete="off" enterKeyHint="search"
                className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut" />
            </label>
            <ul className="mt-2 overflow-hidden rounded-card border border-edge bg-card">
              {!searching && (
                <li className="border-b border-line last:border-b-0">
                  <button type="button" aria-pressed={!part} onClick={() => { onPart(null); done(); }} className="flex min-h-[52px] w-full items-center gap-2 px-4 text-left text-base font-medium">
                    <span className="flex-1">Everywhere</span>{!part && <Check size={17} weight="bold" className="text-acc" aria-hidden />}
                    {places.total > 0 && <span className="text-sm font-normal tabular-nums text-mut">{count(places.total)}</span>}
                  </button>
                </li>
              )}
              {(searching ? found?.parts ?? [] : places.top).map(row)}
              {searching && !found?.parts?.length && (
                <li className="px-4 py-4 text-sm text-mut" aria-live="polite">{found?.q !== term ? "Searching" : found.parts ? "No part of this list has that name" : "That didn\u2019t load. Try again in a moment."}</li>
              )}
            </ul>
            {holdable && <p className="mt-2 pl-1 text-sm text-mut">{HINT}</p>}
          </section>
        )}
      </div>
    </Sheet>
  );
}

/** The smaller lists inside this one as rows, each leading to its own page. */
function InsideRows({ inside, hrefOf }: { inside: InsideList[]; hrefOf: (l: InsideList) => string }) {
  return (
    <ul className="overflow-hidden rounded-card border border-edge bg-card">
      {inside.map((l) => (
        <li key={l.id} className="border-b border-line last:border-b-0">
          <Link href={hrefOf(l)} className="flex min-h-[52px] items-center gap-2 px-4 text-base font-medium"><span className="min-w-0 flex-1 truncate">{l.name}</span>
            <span className="text-sm font-normal tabular-nums text-mut">{l.done > 0 ? `${count(l.done)} of ${count(l.total)}` : count(l.total)}</span></Link>
        </li>
      ))}
    </ul>
  );
}

/** What there is to choose. An area with one resort narrows nothing, but its name is still found by the search. */
const offered = (f: FactParts["facts"][number], total = 0) => typeItems({ total, facts: [f] }).filter((t) => t.members > 1 || !someHaveNone(f.key));

/** The types of one fact as rows; a tap filters and closes. */
function OneType({ fact, onPick }: { fact: FactParts["facts"][number]; onPick: (fact: string) => void }) {
  const box = useRef<HTMLUListElement>(null);
  return (
    <ul ref={box} className="mb-2 overflow-hidden rounded-card border border-edge bg-card">
      {[...offered(fact)].sort((a, b) => (someHaveNone(fact.key) ? a.name.localeCompare(b.name, "en", { numeric: true }) : 0)).map((t) => (
        <li key={t.id} className="border-b border-line last:border-b-0">
          <button type="button" onClick={() => { onPick(t.fact!); box.current?.closest("dialog")?.close(); }} className="flex min-h-[52px] w-full items-center px-4 text-left text-base font-medium"><span className="min-w-0 flex-1 truncate">{t.name}</span>{someHaveNone(fact.key) && <span className="text-sm font-normal tabular-nums text-mut">{count(t.members)}</span>}</button>
        </li>
      ))}
    </ul>
  );
}

/** The types of one fact as pills, the largest first: eight of many, and those you chose or follow. */
function Types({ fact: f, total, chosen, mine, press, canHold, onPick }: {
  fact: FactParts["facts"][number]; total: number; chosen: string | null;
  mine: (p: PartItem) => boolean; press: Press; canHold: (p: PartItem) => boolean; onPick: (fact: string | null) => void;
}) {
  const [whole, setWhole] = useState(false);
  const all = offered(f, total), few = all.length > MANY + 1 && !whole;
  return (
    <section aria-label={factTitle(f.key)}>
      <h3 className="mb-2 pl-1 text-sm font-semibold text-mut">{factTitle(f.key)}</h3>
      <div className="flex flex-wrap gap-2">
        {all.filter((t, i) => !few || i < MANY || t.fact === chosen || mine(t)).map((t) => {
          const on = t.fact === chosen;
          return (
            <button key={t.id} type="button" aria-pressed={on} {...press(t, canHold(t), () => onPick(on ? null : t.fact!))}
              className={`inline-flex min-h-11 select-none items-center gap-1.5 rounded-full border px-4 text-sm font-medium [-webkit-touch-callout:none] ${on ? "border-ink bg-ink text-bg" : "border-edge bg-pill text-ink"}`}>
              {t.name}{(total > 0 || t.own || t.members <= TOTAL_UP_TO) && <span className={`tabular-nums ${on ? "" : "text-mut"}`}>{count(t.members)}</span>}{mine(t) && <Following on={on} />}{on && <X size={13} weight="bold" aria-hidden />}
            </button>
          );
        })}
        {few && <button type="button" onClick={() => setWhole(true)} className="inline-flex min-h-11 items-center px-3 text-sm font-medium text-acc">All {all.length}</button>}
      </div>
      {f.known < total && !someHaveNone(f.key) && <p className="mt-1.5 pl-1 text-sm text-mut">Known for {count(f.known)} of {count(total)}</p>}
      {f.thin && !someHaveNone(f.key) && <p className="mt-1.5 pl-1 text-sm text-mut">Known for {count(f.known)} so far</p>}
    </section>
  );
}

function PlaceRow({ listId, p, depth, flat, chosen, mine, press, canHold, onPick }: {
  listId: string; p: PartItem; depth: number; /** Found by name: no rows below it. */ flat: boolean; chosen: string | null;
  mine: (p: PartItem) => boolean; press: Press; canHold: (p: PartItem) => boolean; onPick: (p: PartItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState<PartItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  // A city has a row of its own from ten things, so a smaller country has none to show.
  const opens = !flat && (p.kind === "continent" || ((p.kind === "country" || p.kind === "state") && p.members >= 10));
  const toggle = () => {
    setOpen(!open);
    if (open || below) return;
    setFailed(false);
    partsBelow(listId, p.id, p.kind).catch(() => null).then((r) => (r ? setBelow(r) : setFailed(true)));
  };
  const on = chosen === p.id, pad = { paddingLeft: 16 + depth * 16 };
  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex items-stretch">
        <button type="button" aria-pressed={on} {...press(p, canHold(p), () => onPick(p))} style={pad}
          className={`flex min-h-[52px] min-w-0 flex-1 select-none items-center gap-2 text-left [-webkit-touch-callout:none] ${opens ? "" : "pr-4"}`}>
          <span className="min-w-0 flex-1">
            <span className={`flex items-center gap-1.5 text-base ${depth ? "" : "font-medium"}`}><span className="truncate">{p.name}</span>{mine(p) && <Following />}</span>
            {p.inside && <span className="block truncate text-sm text-mut">{p.inside}</span>}
          </span>
          {on && <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-medium text-bg">Showing</span>}
          <span className="text-sm tabular-nums text-mut">{count(p.members)}</span>
        </button>
        {opens && (
          <button type="button" aria-expanded={open} aria-label={`${p.kind === "continent" ? "Countries" : p.kind === "country" ? "Places" : "Cities"} in ${p.name}`} onClick={toggle} className="inline-flex w-12 shrink-0 items-center justify-center text-mut">
            <CaretDown size={16} weight="bold" className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
        )}
      </div>
      {open && (below?.length ? (
        <ul className="border-t border-line">
          {below.map((x) => <PlaceRow key={x.id} listId={listId} p={x} depth={depth + 1} flat={false} chosen={chosen} mine={mine} press={press} canHold={canHold} onPick={onPick} />)}
        </ul>
      ) : (
        <p style={{ paddingLeft: 32 + depth * 16 }} className="border-t border-line py-3 pr-4 text-sm text-mut" aria-live="polite">
          {failed ? "That didn\u2019t load. Try again in a moment." : below ? (p.kind === "country" || p.kind === "state" ? "No city here has ten or more" : "Nothing smaller here") : "Loading"}
        </p>
      ))}
    </li>
  );
}
