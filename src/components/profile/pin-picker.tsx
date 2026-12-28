"use client";

import { useState, useTransition } from "react";
import { Check, PushPin } from "@phosphor-icons/react";
import { arrangeProfile, savePins, statIdeas } from "@/app/profile-actions";
import { PIN_LOOK, PinFace } from "@/components/profile/pins";
import type { Person } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { PinnedFact } from "@/lib/list-facts";
import type { ProfileList } from "@/lib/profile";
import { factPin, listPin, type Pinned } from "@/lib/profile-layout";

const H3 = "mb-2 px-1 text-sm font-medium text-mut";
/** How many lists and stats show before "Show all", and of how many lists the stats are asked at once. */
const FEW = 8, AT_ONCE = 30;
const WORDS = ["", "One is", "Two are", "Three are", "Four are", "Five are"];

/** A pin to choose: grey with an empty box until it is ticked, then as on the profile. */
function PinTick({ pin, who, on, off, onPick }: { pin: Pinned; who: Person; on: boolean; off: boolean; onPick: () => void }) {
  const name = pin.list ? pin.list.name : `${pin.fact.value} ${pin.fact.label}, ${pin.fact.list.name}`;
  return (
    <li className="relative w-full max-w-[88px]">
      <button type="button" aria-pressed={on} disabled={off} aria-label={name} onClick={onPick} className={`${PIN_LOOK} disabled:opacity-40`}>
        <span className={`flex w-full flex-col items-center [&>span:first-child]:transition motion-reduce:[&>span:first-child]:transition-none ${on ? "" : "[&>span:first-child]:opacity-75 [&>span:first-child]:grayscale-[.8] [&>span:nth-child(2)]:text-mut"}`}><PinFace pin={pin} who={who} /></span>
        <span aria-hidden className={`absolute right-0 top-[-6px] grid size-[25px] place-items-center rounded-tick border-2 ${on ? "border-done bg-done text-white" : "border-ring bg-card text-transparent"}`}><Check size={14} weight="bold" /></span>
      </button>
    </li>
  );
}

/** A choice that stands ready for who has nothing pinned: these lists, and the first of these stats. */
export type Ready = { lists: string[]; stats: PinnedFact[]; /** Of how many lists the stats were asked. */ asked: number };

/**
 * "Change" beside the pinned row, or an invitation when nothing is pinned. Lists and stats look as they will on the profile (Alex, 24 Dec 2026).
 * By hand only, up to eight together. `ready` opens it by itself, once, with up to five ticked and the rest in grey below them; nothing is pinned
 * until somebody says so (Alex, 28 Dec 2026).
 */
export function PinPicker({ lists, facts, who, max, empty, ready = null }: { lists: ProfileList[]; facts: PinnedFact[]; who: Person; max: number; empty: boolean; ready?: Ready | null }) {
  const [offer, setOffer] = useState(ready);
  const [open, setOpen] = useState(!!ready);
  // What stands ready comes first, so somebody sees at once what was picked and what else there is.
  const at = (l: ProfileList) => { const i = offer?.lists.indexOf(l.id) ?? -1; return i < 0 ? lists.length : i; };
  const mine = [...lists].sort((a, b) => at(a) - at(b)).map(listPin), pinnedFacts = facts.map(factPin);
  const saved = [...lists.filter((l) => l.pin != null).sort((a, b) => a.pin! - b.pin!).map((l) => l.id), ...pinnedFacts.map((p) => p.key)];
  const [chosen, setChosen] = useState(ready ? [...ready.lists, ...ready.stats.slice(0, 1).map((f) => factPin(f).key)] : saved);
  const [ideas, setIdeas] = useState<PinnedFact[] | null>(ready?.stats ?? null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(ready?.asked ?? 0);
  const [allOf, setAllOf] = useState({ lists: false, stats: false });
  const [loading, load] = useTransition();
  const [, save] = useTransition();
  const full = chosen.length >= max;
  // A stat needs two ticks to say something.
  const withStats = lists.filter((l) => l.done > 1).map((l) => l.id), left = withStats.length > asked;
  const [sub] = useState(`Others see these first. ${WORDS[chosen.length] ?? `${chosen.length} are`} ready, change what you like.`);

  const ask = (many: number) => load(async () => {
    const ids = withStats.slice(asked, asked + many);
    const got = ids.length ? await statIdeas(ids, facts.map((f) => f.key)).catch(() => null) : [];
    setFailed(!got);
    if (!got) return;
    setIdeas((now) => [...(now ?? []), ...got]);
    setAsked(asked + ids.length);
  });
  const show = () => { setChosen(saved); setAllOf({ lists: false, stats: false }); setOpen(true); if (!ideas) ask(FEW); };
  const keep = () => {
    const isStat = (k: string) => k.includes(":"), stat = (k: string) => { const [list, key] = k.split(":"); return { list, key }; };
    const off = saved.filter((k) => !chosen.includes(k)), on = chosen.filter((k) => !saved.includes(k));
    if (!off.length && !on.length) return;
    save(async () => {
      const res = await savePins({
        lists: [...off, ...on].every(isStat) ? undefined : chosen.filter((k) => !isStat(k)),
        off: off.filter(isStat).map(stat), on: on.filter(isStat).map(stat),
      }).catch(() => ({ ok: false }));
      if (!res.ok) showToast({ title: "Your pins didn't save", line: "Please try again" });
    });
  };
  const close = () => {
    setOpen(false);
    if (!offer) return keep();
    // Closed in any way: the ready choice doesn't come back, and nothing is pinned.
    setOffer(null);
    save(async () => { await arrangeProfile({ pinsAsked: true }).catch(() => null); });
  };
  const stats = [...pinnedFacts, ...(ideas ?? []).map(factPin).filter((p) => !pinnedFacts.some((f) => f.key === p.key))];
  /** What you chose shows too when it comes after the first eight, and stays when you take it off. */
  const grid = (pins: Pinned[], all: boolean) => (
    <ul className="grid grid-cols-4 justify-items-center gap-x-1 gap-y-4 pt-1.5 max-[359px]:grid-cols-3">
      {pins.filter((p, i) => all || i < FEW || saved.includes(p.key) || chosen.includes(p.key)).map((p) => {
        const on = chosen.includes(p.key);
        return <PinTick key={p.key} pin={p} who={who} on={on} off={!on && full} onPick={() => setChosen(on ? chosen.filter((k) => k !== p.key) : [...chosen, p.key])} />;
      })}
    </ul>
  );
  const more = (label: string, onClick: () => void) => <button type="button" onClick={onClick} disabled={loading} className="mt-1 min-h-11 px-1 text-sm font-medium text-acc disabled:opacity-50">{label}</button>;
  return (
    <>
      {empty ? (
        <button type="button" onClick={show}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-card border border-dashed border-ring px-6 font-medium text-acc">
          <PushPin size={18} aria-hidden />Pin lists and stats
        </button>
      ) : (
        <button type="button" onClick={show} aria-label="Change what is pinned" className="-my-3 min-h-11 px-1 text-sm font-medium text-acc">Change</button>
      )}
      {open && (
        <Sheet title={offer ? "Pin your best" : "Pinned"} sub={offer ? sub : `${chosen.length} of ${max}${full ? ". Take one off to pin another" : " for the row on your profile"}`} onClose={close}
          foot={offer && ((end) => (
            <>
              <p role="status" className="flex-1 text-sm text-mut"><b className="text-base font-semibold text-ink">{chosen.length}</b> of {max}</p>
              <button type="button" onClick={end} className="min-h-12 px-3 font-medium text-mut">Not now</button>
              <button type="button" disabled={!chosen.length} onClick={(e) => { keep(); end(e); }} className="btn px-6 disabled:opacity-50">Pin these</button>
            </>
          ))}>
          <section aria-labelledby="pin-lists">
            <h3 id="pin-lists" className={H3}>Lists</h3>
            {grid(mine, allOf.lists)}
            {!allOf.lists && mine.length > FEW && more(`Show all ${mine.length}`, () => setAllOf({ ...allOf, lists: true }))}
          </section>
          {(stats.length > 0 || withStats.length > 0) && (
            <section aria-labelledby="pin-stats" className="mt-5 pb-1">
              <h3 id="pin-stats" className={H3}>Stats</h3>
              {stats.length > 0 && grid(stats, allOf.stats)}
              {failed ? more("Your stats didn't load. Try again", () => ask(ideas ? AT_ONCE : FEW))
                : !ideas ? <div aria-label="Loading" className="mt-1.5 h-[120px] animate-pulse rounded-card bg-card/60" />
                : (left || (!allOf.stats && stats.length > FEW)) && more(left ? "Show all" : `Show all ${stats.length}`, () => { setAllOf({ ...allOf, stats: true }); if (left) ask(AT_ONCE); })}
            </section>
          )}
        </Sheet>
      )}
    </>
  );
}
