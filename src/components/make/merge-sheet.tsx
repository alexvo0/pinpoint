"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "@phosphor-icons/react";
import { lookMerge, mergeList, undoMerge, type MergeReady } from "@/app/merge-actions";
import { CategoryTile } from "@/components/icon";
import { answersFor, ChangeSheet, SameSheet, type Answers, type Plan } from "@/components/make/goes-to";
import { Sheet } from "@/components/profile/sheet";
import { RatingStars } from "@/components/rating";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import { categoryNames, plural, type ListLook } from "@/lib/categories";
import { logDate } from "@/lib/log-lines";
import { share, type MergeInto, type MergeThing, type MergeTo } from "@/lib/merge-plan";

const NO = "No connection. Try again.", FEW = 3;
const n = (v: number) => v.toLocaleString("en"), of = (v: number, one: string) => `${n(v)} ${one}${v === 1 ? "" : "s"}`;
const card = "overflow-hidden rounded-card border border-edge bg-card", head = "px-1 pb-1.5 text-sm font-medium text-mut", row = "flex min-h-[60px] items-center gap-3 border-b border-line px-4 last:border-b-0";
const look = (l: { icon?: string | null; hue?: string | null }): ListLook => ({ icon: l.icon ?? null, hue: l.hue ?? null });
/** "14 Dec 2026", as exactly as it was filled in. */
const when = (t: MergeThing) => { const [y, m, d] = (t.on ?? "").split("-").map(Number); return y ? logDate({ year: y, month: t.precision === "year" ? null : m, day: t.precision === "day" ? d : null }) : ""; };
/** "19 we have, 7 are new" */
const split = (all: number, fresh: number) => !fresh ? (all === 1 ? "We have it" : `We have all ${n(all)}`) : fresh === all ? (all === 1 ? "New to us" : `All ${n(all)} are new`) : `${n(all - fresh)} we have, ${n(fresh)} ${fresh === 1 ? "is" : "are"} new`;
const some = (names: string[]) => (names.length > 2 ? `${names[0]} and ${n(names.length - 1)} more` : names.join(" and "));

/** Merging a list somebody made into one of ours, or into another one of theirs. Nothing happens before "Merge". */
export function MergeSheet({ id, name, to, onClose }: { id: string; name: string; /** The list that was offered. */ to?: string; onClose: () => void }) {
  const router = useRouter(), key = useRef<string>(undefined);
  const [target, setTarget] = useState(to), [got, setGot] = useState<{ for: string | undefined; ready: MergeReady | null; error: string | null } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set()), [without, setWithout] = useState<Set<string>>(new Set()), [keep, setKeep] = useState<boolean | null>(null);
  const [all, setAll] = useState(false), [sheet, setSheet] = useState<"change" | "same" | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    let live = true;
    lookMerge(id, target).catch(() => ({ ok: false as const, error: NO })).then((r) => { if (live) setGot({ for: target, ready: r.ok ? r.data : null, error: r.ok ? null : r.error }); });
    return () => { live = false; };
  }, [id, target]);
  const now = got && got.for === target ? got : null, ready = now?.ready ?? null, goes = ready?.to ?? null;
  // The first answer is the one that fits best: it stays among the choices.
  const [first, setFirst] = useState<MergeTo | null>(null);
  if (goes?.kind === "ours" && !first) setFirst(goes);

  const things = ready?.look.things ?? [], picked = things.filter((t) => !off.has(t.id));
  const planned = (said: Answers): { into: MergeInto[]; stay: MergeThing[] } => goes?.kind === "ours" ? share({ name, things: picked }, ready!.sorted, ready!.on, goes, ready!.lists, said, categoryNames()) : { into: [], stay: [] };
  const near = ready?.sorted.near.filter((x) => picked.some((t) => t.mine && t.name === x.name)) ?? [];
  const { into, stay } = planned(answersFor(near)), going = into.filter((x) => !without.has(x.list.id));
  const own = goes?.kind === "own" ? goes.list : null, both = own ? picked.filter((t) => ready!.on[own.id]?.includes(t.id)).length : 0;
  const others = ready?.look.others ?? 0, keeps = others > 0 || (keep ?? ready?.look.numbered ?? false);
  const extra = ready && !keeps ? [ready.look.notes && of(ready.look.notes, "note"), ready.look.photos && of(ready.look.photos, "photo")].filter(Boolean).join(" and ") : "";
  const count = own ? picked.length : going.reduce((v, x) => v + x.items.length, 0), known = (t: MergeThing) => (t.mine && ready?.sorted.sure.get(t.name)?.name) || t.name;
  const moves = new Set(into.flatMap((x) => x.items.map((i) => i.mine))), rows = own ? things : things.filter((t) => off.has(t.id) || moves.has(t.id));

  const merge = async (said: Answers) => {
    if (!goes || busy) return;
    setBusy(true); setError(null);
    key.current ??= crypto.randomUUID();
    const k = key.current, send = own ? [{ list: own.id, items: picked.map((t) => ({ mine: t.id })) }] : planned(said).into.filter((x) => !without.has(x.list.id)).map((x) => ({ list: x.list.id, items: x.items }));
    const r = send.length ? await mergeList(k, id, send, keeps).catch(() => ({ ok: false as const, error: NO })) : { ok: false as const, error: "Nothing to merge" };
    if (!r.ok) { setBusy(false); return setError(r.error); }
    const undo = async () => {
      const u = await undoMerge(k, true).catch(() => ({ ok: false as const, error: NO }));
      if (!u.ok) return showToast({ title: "That didn\u2019t work", line: u.error });
      showToast({ title: `${u.data.name} is back` });
      router.push(`/l/${u.data.slug}`);
    };
    router.replace(`/l/${r.data.slug}`);
    if (!closed.current) onClose();
    // Once the pop-up is gone, or the message goes with it.
    setTimeout(() => showToast({ title: `Merged into ${r.data.name}`, action: { label: "Undo", run: () => void undo() }, stay: 12_000 }), 100);
  };
  const go = () => (near.length ? setSheet("same") : void merge({}));
  const asPlan = (t: MergeTo | null): Plan => ({ target: !t ? { to: "new" } : t.kind === "own" ? { to: "mine", list: t.list } : { to: "ours", list: t.list, also: [] }, sorted: null });
  const change = <button type="button" onClick={() => setSheet("change")} className="-my-2 -mr-2 min-h-11 shrink-0 px-2 font-medium text-acc">{goes ? "Change" : "Choose"}</button>;
  const several = into.length > 1;
  const box = (t: MergeThing) => {
    const on = !off.has(t.id), day = when(t);
    return (
      <li key={t.id} className="border-b border-line last:border-b-0">
        <button type="button" role="checkbox" aria-checked={on} onClick={() => setOff((s) => { const x = new Set(s); if (on) x.add(t.id); else x.delete(t.id); return x; })} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left focus-visible:-outline-offset-2">
          <span className="min-w-0 flex-1 py-2 leading-snug"><b className="block truncate font-medium">{known(t)}</b>{(day || t.rating) && <span className="flex items-center gap-2 text-sm text-mut">{day}{t.rating && <RatingStars value={t.rating} />}</span>}</span>
          <span className={`grid size-[26px] shrink-0 place-items-center rounded-tick border-2 ${on ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" aria-hidden /></span>
        </button>
      </li>
    );
  };
  return (
    <Sheet title="Merge this list" onClose={() => { closed.current = true; onClose(); }} foot={() => <button type="button" disabled={!count || busy || !now} onClick={go} className="btn min-h-12 flex-1 px-5 disabled:opacity-50">{busy ? "Merging" : "Merge"}</button>}>
      <div className="grid grid-cols-1 gap-4 pb-3 text-left text-ink">
        <section aria-label="Goes to">
          <div className="flex items-baseline justify-between"><h3 className={head}>Goes to</h3>{several && change}</div>
          {!now ? <div className={`${card} ${row} min-h-[68px]`} aria-busy><span aria-hidden className="size-10 shrink-0 animate-pulse rounded-tile bg-segb" /><span role="status" className="text-mut">Looking it up</span></div>
            : several ? (
              <ul className={card}>
                {into.map((x) => {
                  const on = !without.has(x.list.id);
                  return (
                    <li key={x.list.id} className="border-b border-line last:border-b-0">
                      <button type="button" role="switch" aria-checked={on} onClick={() => setWithout((s) => { const y = new Set(s); if (on) y.add(x.list.id); else y.delete(x.list.id); return y; })} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left focus-visible:-outline-offset-2">
                        <CategoryTile categoryKey={x.list.under ?? x.list.type} look={look(x.list)} size={32} />
                        <span className="min-w-0 flex-1 py-2 leading-snug"><b className="block truncate font-medium">{x.list.name}</b><span className="block text-sm text-mut">{n(x.items.length)} {plural(x.list.type, x.items.length)}{x.fresh > 0 && `, ${n(x.fresh)} ${x.fresh === 1 ? "is" : "are"} new`}</span></span>
                        <Switch on={on} />
                      </button>
                    </li>
                  );
                })}
                {!keeps && stay.length > 0 && <Stays name={name} icon={ready!.look} things={stay} />}
              </ul>
            ) : (
              <ul className={card}>
                <li className={`${row} min-h-[68px]`}>
                  {goes ? <><CategoryTile categoryKey={own ? "other" : goes.kind === "ours" ? goes.list.under ?? goes.list.type : null} look={look(goes.list)} size={40} />
                    <span className="min-w-0 flex-1 py-2 leading-snug"><b className="line-clamp-2 text-[17px] font-semibold [overflow-wrap:anywhere]">{goes.list.name}</b>
                      <span className="block text-sm text-mut">{own ? (both ? `${n(picked.length - both)} ${picked.length - both === 1 ? "is" : "are"} added, ${n(both)} ${both === 1 ? "is" : "are"} on both` : `${n(picked.length)} ${picked.length === 1 ? "is" : "are"} added`) : into[0] ? split(into[0].items.length, into[0].fresh) : "Nothing here fits"}</span></span></>
                    : <span className="min-w-0 flex-1 text-mut">{now.error ?? "Pick a list"}</span>}
                  {goes || !now.error ? change : null}
                </li>
                {goes && !keeps && stay.length > 0 && <Stays name={name} icon={ready!.look} things={stay} />}
              </ul>
            )}
        </section>
        {rows.length > 0 && (
          <section aria-label={`From ${name}`}>
            <h3 className={`${head} truncate`}>From {name}</h3>
            <ul className={card}>
              {(all || rows.length <= FEW + 1 ? rows : rows.slice(0, FEW)).map(box)}
              {!all && rows.length > FEW + 1 && <li><button type="button" onClick={() => setAll(true)} className="min-h-12 w-full px-4 text-left font-medium text-acc">Show all {n(rows.length)}</button></li>}
            </ul>
          </section>
        )}
        {extra && goes && <div className={`${card} px-4 py-2.5 leading-snug`}><b className="block font-medium">{extra}</b><span className="block text-sm text-mut">{!own ? "Go to your logs, only you see them" : own.open ? "Go along, and others see that list" : "Go along to that list"}</span></div>}
        {ready && goes && (others ? (
          <div className={`${card} px-4 py-2.5 leading-snug`}><b className="block truncate font-medium">{name} stays</b><span className="block text-sm text-mut">{others === 1 ? "1 other is on it" : `${n(others)} others are on it`}</span></div>
        ) : (
          <button type="button" role="switch" aria-checked={keeps} onClick={() => setKeep(!keeps)} className={`${card} flex min-h-14 items-center gap-3 px-4 text-left`}><b className="min-w-0 flex-1 truncate font-medium">Keep {name} too</b><Switch on={keeps} /></button>
        ))}
        {error && !sheet && <p role="alert" className="px-1 text-sm font-medium text-bad">{error}</p>}
      </div>
      {sheet === "change" && <ChangeSheet without={id} plan={asPlan(goes)} first={first && asPlan(first)} onGo={(t) => { if (t.to !== "new") { setTarget(t.list.id); setWithout(new Set()); setError(null); key.current = undefined; } }} onClose={() => setSheet(null)} />}
      {sheet === "same" && <SameSheet near={near} count={count} verb="Merge" busy={busy ? "Merging" : null} error={error} onAdd={(a) => void merge(a)} onClose={() => { setSheet(null); setError(null); }} />}
    </Sheet>
  );
}

const Stays = ({ name, icon, things }: { name: string; icon: { icon: string | null; hue: string | null }; things: MergeThing[] }) => (
  <li className={row}><CategoryTile categoryKey="other" look={look(icon)} size={32} /><span className="min-w-0 flex-1 py-2 leading-snug"><b className="block truncate font-medium">{name}</b><span className="block truncate text-sm text-mut">{some(things.map((t) => t.name))} {things.length === 1 ? "stays" : "stay"} here</span></span></li>
);
