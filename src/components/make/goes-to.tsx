"use client";

import { useEffect, useRef, useState } from "react";
import { CaretLeft, CaretRight, Check } from "@phosphor-icons/react";
import { importLists, importTo, listsYouMade, namesCloseInFiles, namesInFiles, type ImportItem, type OwnOne } from "@/app/import-actions";
import { bringIn, findAddresses, makeList, matchNames } from "@/app/own-list-actions";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { inParts, visitsOf, type Thing } from "@/components/make/to-picks";
import { Sheet } from "@/components/profile/sheet";
import { asCategory, category, categoryNames, type ListLook } from "@/lib/categories";
import { goesTo, groupOf, isPick, kindOfNames, recognise, sortOut, type FileSays, type Near, type Option, type OurList, type Told } from "@/lib/import-goes";
import { plain } from "@/lib/list-words";
import { NAME_KINDS } from "@/lib/name-files";
import { guessDetails, guessLook, guessWord, MAX_NAMES, NO_PLACE, type NameMatch, type Pick, type Place } from "@/lib/own-lists";
import { sortNames } from "@/lib/sort-names";
import type { Way } from "@/lib/ways";

const NO = "No connection. Try again.", TITLE = new Set<string>(NAME_KINDS);
const look = (l: { icon?: string | null; hue?: string | null }): ListLook => ({ icon: l.icon ?? null, hue: l.hue ?? null } as ListLook);
/** ours: straight into one of our lists. new: a list of their own. mine: one they made before. */
export type Target = { to: "ours"; list: OurList; also: OurList[] } | { to: "new" } | { to: "mine"; list: OwnOne };
type Found = { rows: NameMatch[]; country: string | null };
type Sorted = ReturnType<typeof sortOut>;
export type Plan = { target: Target; sorted: Sorted | null };

/** Without an answer a hundred films we know would go in as new, so then it says to try again. */
const inFiles = async (names: string[], kinds: string[]) => { const got = await namesInFiles(names, kinds); if (!got) throw new Error("names"); return got; };
/** What each name is on a list of these kinds, and how many of them stand on each of our lists. */
async function sortFor(types: string[], found: Found, years: Map<string, number>, told: Map<string, Told> | null): Promise<{ sorted: Sorted; ids: string[] }> {
  const sorted = await sortNames(types, found, years, inFiles, namesCloseInFiles, told);
  return { sorted, ids: [...sorted.sure.values()].filter((x) => !x.row).map((x) => x.id) };
}

/** Films or books out of the file of another app: what they are is known, so they go to our catalogue of them. */
export async function planTitles(kind: string, names: string[], years: Map<string, number>, told: Map<string, Told>): Promise<Plan | { error: string }> {
  try {
    const found: Found = { rows: [], country: null }, types = groupOf(kind);
    for (let i = 0; i < names.length; i += MAX_NAMES) {
      const r = await matchNames(names.slice(i, i + MAX_NAMES), "");
      if (!r.ok) return { error: r.error };
      found.rows.push(...r.data.rows);
    }
    const { sorted, ids } = await sortFor(types, found, years, told), lists = await importLists(ids, types);
    if (!lists.ok) return { error: lists.error };
    const to = goesTo(lists.data, types, names.length);
    return to ? { target: { to: "ours", ...to }, sorted } : { error: "We have no list for these yet." };
  } catch { return { error: NO }; }
}

/** Looks the names of a file up as soon as it is picked, and says where they go. */
export function useGoes(names: string[], says: FileSays, years: Map<string, number>, own: boolean, on: boolean, /** The list of ours they are on: everything goes there. */ here?: string, /** What the file of another app says of each name. */ told: Map<string, Told> | null = null) {
  const key = on ? names.join("\n") : "";
  const [got, setGot] = useState<{ key: string; found: Found | null; plan: Plan; first: Plan | null; error: string | null } | null>(null), [busy, setBusy] = useState(false);
  const now = useRef({ says, years, own, here, told });
  useEffect(() => { now.current = { says, years, own, here, told }; });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(async () => {
      const all = key.split("\n"), { says: s, years: y, own: mine, here: at, told: t } = now.current, NEW: Plan = { target: { to: "new" }, sorted: null };
      const done = (g: Omit<NonNullable<typeof got>, "key">) => { if (live) setGot({ key, ...g }); };
      try {
        const found: Found = { rows: [], country: null };
        for (let i = 0; i < all.length && live; i += MAX_NAMES) {
          const r = await matchNames(all.slice(i, i + MAX_NAMES), s.names[0] ?? "");
          if (!r.ok) return done({ found: null, plan: NEW, first: null, error: r.error });
          found.rows.push(...r.data.rows); found.country ??= r.data.country;
        }
        let types = live ? recognise(s, found.rows, categoryNames()) : null;
        // Most films are no thing of ours yet, so a few of the names are looked up among all titles we know.
        if (!types && live && !s.ranked && !s.names.some(isPick)) { const few = all.slice(0, 40); types = kindOfNames(few, await inFiles(few, [...NAME_KINDS])); }
        if (!types) return done({ found, plan: NEW, first: null, error: null });
        const { sorted, ids } = await sortFor(types, found, y, t), lists = await importLists(ids, types), to = lists.ok ? goesTo(lists.data, types, all.length, at) : null;
        const plan: Plan | null = to && { target: { to: "ours", ...to }, sorted };
        done({ found, plan: plan && !mine ? plan : NEW, first: plan, error: null });
      } catch { done({ found: null, plan: NEW, first: null, error: NO }); }
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  const ready = got?.key === key && key !== "" ? got : null;
  /** Somebody picks another place for them. */
  const go = async (target: Target) => {
    if (!ready) return;
    if (target.to !== "ours") return setGot({ ...ready, plan: { target, sorted: null } });
    if (ready.first?.target.to === "ours" && ready.first.target.list.id === target.list.id) return setGot({ ...ready, plan: ready.first });
    if (!ready.found) return;
    setBusy(true);
    try {
      const types = groupOf(target.list.type), { sorted, ids } = await sortFor(types, ready.found, years, told), lists = await importLists(ids, types);
      setGot({ ...ready, plan: { target: { ...target, list: (lists.ok && lists.data.find((l) => l.id === target.list.id)) || target.list }, sorted } });
    } catch { setGot({ ...ready, error: NO }); }
    setBusy(false);
  };
  return { plan: ready?.plan ?? null, first: ready?.first ?? null, error: ready?.error ?? null, looking: on && (!ready || busy), go };
}

const few = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ").replace(/, ([^,]*)$/, " and $1"));
/** "13 we have, 13 are new" */
function countsOf({ target, sorted }: Plan): string {
  if (target.to !== "ours" || !sorted) return "";
  const all = sorted.sure.size + sorted.near.length + sorted.fresh.length, fresh = sorted.fresh.length, n = (v: number) => v.toLocaleString("en"), are = fresh === 1 ? "is" : "are";
  if (!target.list.takes) return fresh ? `${n(all - fresh)} are on it. ${few(sorted.fresh)} ${fresh === 1 ? "stays" : "stay"} out` : all === 1 ? "It is on it" : `All ${n(all)} are on it`;
  if (TITLE.has(target.list.type)) return fresh + sorted.near.length ? `${n(sorted.sure.size)} found, ${n(fresh + sorted.near.length)} to check` : `${all === 1 ? "Found" : `All ${n(all)} found`}`;
  return fresh === all ? (all === 1 ? "New to us" : `All ${n(all)} are new`) : fresh ? `${n(all - fresh)} we have, ${n(fresh)} ${are} new` : all === 1 ? "We have it" : `We have all ${n(all)}`;
}
const listName = (t: Extract<Target, { to: "ours" }>) => [t.list, ...t.also].map((l) => l.name).join(" and ");

const head = "px-1 pb-1.5 text-sm font-medium text-mut", card = "overflow-hidden rounded-card border border-edge bg-card";
export function GoesCard({ plan, name, count, looking, onChange }: { plan: Plan | null; /** What a list of their own would be called. */ name: string; count: number; looking: boolean; onChange: () => void }) {
  const t = plan?.target;
  return (
    <section aria-label="Goes to">
      <h3 className={head}>Goes to</h3>
      <div className={`${card} flex min-h-[68px] items-center gap-3 px-4`} aria-busy={looking}>
        {!t || looking ? <><span aria-hidden className="size-10 shrink-0 animate-pulse rounded-tile bg-segb" /><span role="status" className="min-w-0 flex-1 text-mut">Looking up {count.toLocaleString("en")} {count === 1 ? "name" : "names"}</span></> : (
          <>
            {t.to === "ours" ? <CategoryTile categoryKey={t.list.under ?? t.list.type} look={look(t.list)} size={40} /> : <CategoryTile categoryKey="other" look={t.to === "mine" ? look(t.list) : guessLook(name, "other")} size={40} />}
            <span className="min-w-0 flex-1 py-2 leading-snug">
              <b className="line-clamp-2 text-[17px] font-semibold [overflow-wrap:anywhere]">{t.to === "ours" ? listName(t) : t.to === "mine" ? t.list.name : name}</b>
              <span className="block text-sm text-mut">{t.to === "ours" ? countsOf(plan) : t.to === "mine" ? "A list you made" : "A new list, only you see it"}</span>
            </span>
            <button type="button" onClick={onChange} className="-mr-2 min-h-11 shrink-0 px-2 font-medium text-acc">Change</button>
          </>
        )}
      </div>
    </section>
  );
}

const Dot = ({ on }: { on: boolean }) => <span aria-hidden className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${on ? "border-acc after:size-2.5 after:rounded-full after:bg-acc" : "border-ring"}`} />;
/** "Where do they go?" */
export function ChangeSheet({ plan, first, without, onGo, onClose }: { plan: Plan; /** The list that is merged: it can't go into itself, and a new one makes no sense. */ without?: string; first: Plan | null; onGo: (t: Target) => void; onClose: () => void }) {
  const [pick, setPick] = useState<Target>(plan.target), [more, setMore] = useState(false);
  const [mine, setMine] = useState<OwnOne[]>([]), [all, setAll] = useState<OurList[] | null>(null);
  useEffect(() => { void listsYouMade().then((all) => setMine(all.filter((l) => l.id !== without)), () => {}); }, [without]);
  const ours = [first, plan].flatMap((p) => (p?.target.to === "ours" ? [p] : [])).filter((p, i, a) => a.findIndex((x) => x.target.to === "ours" && p.target.to === "ours" && x.target.list.id === p.target.list.id) === i);
  const same = (t: Target) => t.to === pick.to && (t.to === "new" || (pick.to !== "new" && t.list.id === pick.list.id));
  const line = (t: Target, title: string, sub: string | null, tile: React.ReactNode, id: string) => (
    <li key={id} className="border-b border-line last:border-b-0">
      <button type="button" role="radio" aria-checked={same(t)} onClick={() => { setPick(t); setMore(false); }} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left hover:bg-bg focus-visible:-outline-offset-2">
        {tile}<span className="min-w-0 flex-1 py-2 leading-snug"><b className="block truncate font-medium">{title}</b>{sub && <span className="block text-sm text-mut">{sub}</span>}</span><Dot on={same(t)} />
      </button>
    </li>
  );
  const open = () => { setMore(true); if (!all) void importLists([], null).then((r) => setAll(r.ok ? r.data.sort((a, b) => a.name.localeCompare(b.name)) : []), () => setAll([])); };
  // One they picked under "Another category" stands among the first.
  const chosen = pick.to === "ours" && !ours.some((p) => p.target.to === "ours" && p.target.list.id === pick.list.id) ? pick : null;
  const ourTile = (l: OurList) => <CategoryTile categoryKey={l.under ?? l.type} look={look(l)} size={32} />;
  return (
    <Sheet title={more ? "Another category" : without ? "Merge with" : "Where do they go?"} onClose={onClose} foot={more ? null : (end) => <button type="button" disabled={!!without && pick.to === "new"} onClick={(e) => { onGo(pick); end(e); }} className="btn min-h-12 flex-1 px-5 disabled:opacity-50">Done</button>}>
      {more ? (
        <div className="grid gap-3 pb-2">
          <button type="button" onClick={() => setMore(false)} className="-my-1 inline-flex min-h-11 items-center gap-1 justify-self-start font-medium text-mut"><CaretLeft size={16} aria-hidden />Back</button>
          {!all ? <div role="status" aria-label="Loading" className="h-40 animate-pulse rounded-card bg-segb/60" /> : (
            <ul role="radiogroup" aria-label="Another category" className={card}>
              {all.map((l) => line({ to: "ours", list: l, also: [] }, l.name, null, ourTile(l), l.id))}
              {!all.length && <li className="px-4 py-4 text-sm text-mut">That didn&rsquo;t load. Try again.</li>}
            </ul>
          )}
        </div>
      ) : (
        <div className="grid gap-4 pb-2">
          <ul role="radiogroup" aria-label="Where do they go?" className={`${card} empty:hidden`}>
            {ours.map((p) => p.target.to === "ours" && line(p.target, listName(p.target), countsOf(p) || null, ourTile(p.target.list), p.target.list.id))}
            {chosen && line(chosen, chosen.list.name, null, ourTile(chosen.list), chosen.list.id)}
            {!without && line({ to: "new" }, "A new list of your own", "Only you see it", <CategoryTile categoryKey="other" size={32} />, "new")}
          </ul>
          {mine.length > 0 && (
            <section><h3 className={head}>On a list you made</h3>
              <ul role="radiogroup" aria-label="On a list you made" className={card}>
                {mine.map((l) => line({ to: "mine", list: l }, l.name, `${l.things.toLocaleString("en")} ${l.things === 1 ? "thing" : "things"}`, <CategoryTile categoryKey="other" look={look(l)} size={32} />, l.id))}
              </ul></section>
          )}
          <button type="button" onClick={open} className={`${card} flex min-h-14 items-center px-4 text-left font-medium`}><span className="flex-1">Another category</span><CaretRight size={16} className="text-mut" aria-hidden /></button>
        </div>
      )}
    </Sheet>
  );
}

/** What somebody said about names that come close: the thing it is, or null for a new one. */
export type Answers = Record<string, Option | null>;
export const answersFor = (near: Near[]): Answers => Object.fromEntries(near.map((n) => [n.name, n.on ? n.options[0] : null]));
const about = (o: Option) => o.line ?? category(o.type).label;
/** One screen for all names that may be one of ours. Unticked comes in as new. */
export function SameSheet({ near, count, verb, busy, error, onAdd, onClose }: { near: Near[]; count: number; /** Instead of "Add 26". */ verb?: string; busy: string | null; error: string | null; onAdd: (a: Answers) => void; onClose: () => void }) {
  const [said, setSaid] = useState<Answers>(() => answersFor(near)), [shown, setShown] = useState<Record<string, Option>>({}), [asking, setAsking] = useState<Near | null>(null);
  return (
    <Sheet title="Are these the same?" onClose={onClose} foot={() => <button type="button" disabled={!!busy} onClick={() => onAdd(said)} className="btn min-h-12 flex-1 px-5 disabled:opacity-50">{busy ?? verb ?? `Add ${count.toLocaleString("en")}`}</button>}>
      <ul className={`${card} mb-2`}>
        {near.map((n) => {
          const o = said[n.name] ?? shown[n.name] ?? n.options[0], on = !!said[n.name], several = n.options.length > 1;
          const words = <><span className="block text-sm text-mut [overflow-wrap:anywhere]">{n.name}</span><b className="block font-medium [overflow-wrap:anywhere]">{o.name}</b>{(o.line || several) && <span className="flex items-center gap-1.5 text-sm text-mut">{o.country && <Flag code={o.country} size={14} />}{about(o)}</span>}</>;
          return (
            <li key={n.name} className="flex min-h-[60px] items-center border-b border-line last:border-b-0">
              {several ? <button type="button" onClick={() => setAsking(n)} aria-label={`What is ${n.name}? Now ${o.name}`} className="min-w-0 flex-1 py-2.5 pl-4 text-left leading-snug">{words}</button> : <span className="min-w-0 flex-1 py-2.5 pl-4 leading-snug">{words}</span>}
              <button type="button" role="checkbox" aria-checked={on} aria-label={`${n.name} is ${o.name}`} onClick={() => { setShown((s) => ({ ...s, [n.name]: o })); setSaid((s) => ({ ...s, [n.name]: on ? null : o })); }} className="grid min-h-[60px] w-14 shrink-0 place-items-center">
                <span className={`grid size-[26px] place-items-center rounded-tick border-2 ${on ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" aria-hidden /></span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mb-2 px-1 text-sm font-medium text-bad">{error}</p>}
      {asking && (
        <Sheet title={asking.name} onClose={() => setAsking(null)}>
          <ul className={`${card} mb-2`}>
            {[...asking.options, null].map((o) => (
              <li key={o?.id ?? "none"} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => { setSaid((s) => ({ ...s, [asking.name]: o })); if (o) setShown((s) => ({ ...s, [asking.name]: o })); setAsking(null); }} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left hover:bg-bg">
                  <span className="min-w-0 flex-1 py-2 leading-snug"><b className="block font-medium [overflow-wrap:anywhere]">{o ? o.name : "None of these"}</b>{o && <span className="flex items-center gap-1.5 text-sm text-mut">{o.country && <Flag code={o.country} size={14} />}{about(o)}</span>}</span>
                  <Dot on={(said[asking.name]?.id ?? null) === (o?.id ?? null)} />
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </Sheet>
  );
}

/** Puts them into a list of ours. The same key on a second try goes on where it stopped. */
export async function intoOurs(key: string, plan: Plan, things: Thing[], said: Answers, way: Way | null, called: string, say: (done: number) => void): Promise<{ error: string } | { n: number }> {
  if (plan.target.to !== "ours" || !plan.sorted) return { error: NO };
  const { list, also } = plan.target, { sure } = plan.sorted;
  const what = (name: string): Option | null => sure.get(name) ?? said[name] ?? null;
  const go = things.filter((t) => list.takes || what(t.name)), places = new Map<string, Place>();
  if (!go.length) return { error: `Nothing in this file is on ${list.name}.` };
  // A museum we don't have: its place, when the file says which city it is in.
  const bare = list.takes && !NO_PLACE.has(list.type) ? go.filter((t) => !what(t.name) && !t.place).map((t) => t.name).slice(0, 100) : [];
  if (bare.length && called) {
    const r = await findAddresses(bare, called, null).catch(() => null);
    if (r?.ok && r.data.city && ` ${plain(called)} `.includes(` ${plain(r.data.city)} `)) r.data.found.forEach((f, i) => { if (f) places.set(bare[i], f.place); });
  }
  let n = 0;
  for (let i = 0; i < go.length; i += MAX_NAMES) {
    say(i);
    const part = go.slice(i, i + MAX_NAMES), visits = await visitsOf(part);
    const items = part.map((t): ImportItem => {
      const o = what(t.name), more = { name: t.name, ...(t.note && { note: t.note }), logs: visits(t) };
      return o ? { ...more, ...(o.row ? { row: o.row } : { id: o.id }) } : { ...more, place: (t.place as Place | undefined) ?? places.get(t.name) };
    });
    const r = await importTo(key, list.id, items, way, also.map((l) => l.id), i + MAX_NAMES >= go.length).catch(() => ({ ok: false as const, error: NO }));
    if (!r.ok) return { error: r.error };
    n += r.data.n;
  }
  return { n };
}

/** Onto a list they made, or a new one with the name of the file. Gives where it is. */
export async function intoOwn(target: Target, things: Thing[], called: string, numbers: boolean, say: (done: number) => void, /** Films out of another app, with the year of each. */ of?: { kind: string; years: Map<string, number> }): Promise<{ error: string } | { id: string; slug: string; /** Not all of them came along. */ short: boolean }> {
  let made = target.to === "mine" ? { id: target.list.id, slug: target.list.slug } : null;
  const name = (target.to === "mine" ? target.list.name : called).slice(0, 120);
  const error = await inParts(things, name, of?.kind ?? null, say, async (picks: Pick[]) => {
    const sent = picks.map((p) => ({ ...p, options: undefined }));
    if (made) { const r = await bringIn(made.id, sent).catch(() => ({ ok: false as const, error: NO })); return r.ok ? null : r.error; }
    const types = picks.flatMap((p) => p.type ?? []), most = types.toSorted((a, b) => types.filter((t) => t === b).length - types.filter((t) => t === a).length)[0];
    const kind = (most && types.filter((t) => t === most).length * 2 >= picks.length && asCategory(most)) || "other", own = guessLook(name, kind);
    const has = (test: (v: NonNullable<Pick["visits"]>[number]) => unknown) => picks.some((p) => p.visits?.some(test));
    const details = kind === "other" ? [...new Set([...guessDetails(name), ...(has((v) => v.rating) ? ["rating"] : []), ...(has((v) => v.fields?.venue) ? ["venue"] : []), ...(has((v) => v.companions?.length) ? ["companions"] : [])])] : [];
    const r = await makeList({ name, category: kind, picks: sent, sees: "private", details, ranked: true,
      fields: { description: "", themes: null, icon: own.icon, hue: own.hue, tick_word: kind === "other" ? guessWord(name) : null, show_total: null, under: null, default_order: null, numbers } }).catch(() => ({ ok: false as const, error: NO }));
    if (!r.ok) return r.error;
    made = r.data;
    return null;
  }, of?.years);
  const at = made as { id: string; slug: string } | null;
  return at ? { id: at.id, slug: at.slug, short: !!error } : { error: error ?? NO };
}
