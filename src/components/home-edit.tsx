"use client";

import { startTransition, use, useOptimistic } from "react";
import { ArrowDown, ArrowUp, Check, DotsSixVertical, Minus, Plus } from "@phosphor-icons/react";
import { setHomeOrder, setHomeTheme, setListOnHome } from "@/app/actions";
import { CategoryTile } from "@/components/icon";
import { shiftOf, useDrag } from "@/components/make/drag";
import { showToast } from "@/components/toast";
import type { HomeList } from "@/lib/data";
import { groupByTheme, inOrder, type HomeTheme } from "@/lib/home-themes";

const CARD = "rounded-card border border-cl bg-card";
const HEAD = "px-1 text-sm font-medium text-mut";

/**
 * Home while you rearrange it: the same lists under the same themes, now to drag, to take off Home and to put back.
 * `used`: the themes that have a public list; another one is of no use here, unless you have it already. Every change is kept at once.
 */
export function HomeEdit({ lists: nowLists, themes: nowThemes, used }: { lists: HomeList[]; themes: HomeTheme[]; used: Promise<number[]> }) {
  const some = use(used);
  const [lists, setLists] = useOptimistic(nowLists);
  const [themes, setThemes] = useOptimistic(nowThemes);
  const save = (show: () => void, work: () => Promise<{ ok: boolean }>) => startTransition(async () => {
    show();
    const r = await work().catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const order = (ids: string[]) => {
    const next = inOrder(lists, ids);
    save(() => setLists(next), () => setHomeOrder(next.map((l) => l.id)));
  };
  const put = (l: HomeList, onHome: boolean) => save(() => setLists(lists.map((x) => (x.id === l.id ? { ...x, onHome } : x))), () => setListOnHome(l.id, onHome));

  const shown = lists.filter((l) => l.onHome), off = lists.filter((l) => !l.onHome);
  const groups = groupByTheme(shown, themes).filter((g) => g.ids.length > 0), named = groups.filter((g) => g.theme);
  const inUse = (all: HomeTheme[]) => new Set(groupByTheme(shown, all).flatMap((g) => g.theme?.id ?? []));
  const on = inUse(themes);
  const toggle = (t: HomeTheme) => {
    const want = !on.has(t.id);
    // Without a choice of your own, would your lists say the same? Then there is nothing to remember.
    const plain = themes.map((x) => (x.id === t.id ? { ...x, shown: null } : x)), byLists = inUse(plain).has(t.id) === want;
    save(() => setThemes(byLists ? plain : themes.map((x) => (x.id === t.id ? { ...x, shown: want } : x))), () => setHomeTheme(t.id, want, byLists));
  };
  const moveGroup = (i: number, by: number) => {
    const next = groups.map((g) => g.ids);
    [next[i], next[i + by]] = [next[i + by], next[i]];
    order(next.flat());
  };
  const offer = themes.filter((t) => t.shown || some.includes(t.id) || lists.some((l) => l.themes.includes(t.id)));

  return (
    <>
      {!shown.length && <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>Your lists are all off Home. Put one back below.</p>}
      {groups.map((g, i) => {
        const name = g.theme?.name ?? (named.length ? "Other lists" : "Lists"), at = g.theme ? named.indexOf(g) : -1;
        return (
          <section key={g.theme?.key ?? ""} aria-label={name} className="mt-4">
            <div className="mb-1 flex min-h-11 items-center">
              <h2 className={`${HEAD} flex-1`}>{name}</h2>
              {named.length > 1 && at >= 0 && ([[-1, "up", ArrowUp], [1, "down", ArrowDown]] as const).map(([by, word, Arrow]) => (
                <button key={by} type="button" aria-label={`Move ${name} ${word}`} title={`Move ${word}`} disabled={!named[at + by]} onClick={() => moveGroup(i, by)}
                  className="inline-flex size-11 items-center justify-center rounded-full text-mut hover:text-ink disabled:opacity-30"><Arrow size={18} weight="bold" aria-hidden /></button>
              ))}
            </div>
            <Rows lists={g.ids.flatMap((id) => shown.find((l) => l.id === id) ?? [])} onOrder={order} onOff={(l) => put(l, false)} />
          </section>
        );
      })}
      {off.length > 0 && (
        <section aria-labelledby="off-home" className="mt-6">
          <h2 id="off-home" className={HEAD}>Not on Home</h2>
          <p className="mb-2 mt-0.5 px-1 text-sm text-mut">You still follow these, and they still count.</p>
          <ul className={`${CARD} overflow-hidden`}>
            {off.map((l) => (
              <li key={l.id} className="flex min-h-[62px] items-center border-b border-line pr-4 last:border-b-0">
                <Turn on={false} name={l.name} onClick={() => put(l, true)} /><Name list={l} dim />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="edit-themes" className="mt-6 pb-4">
        <h2 id="edit-themes" className={HEAD}>Themes</h2>
        <p className="mt-0.5 px-1 text-sm text-mut">They follow from your lists. Lists of a theme you take off go under Other lists.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {offer.map((t) => (
            <button key={t.id} type="button" aria-pressed={on.has(t.id)} onClick={() => toggle(t)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-medium ${on.has(t.id) ? "border-ink bg-ink text-bg" : "border-dashed border-ring text-mut"}`}>
              {on.has(t.id) ? <Check size={14} weight="bold" aria-hidden /> : <Plus size={14} weight="bold" aria-hidden />}{t.name}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

/** The lists of one theme. The handle drags, so a finger anywhere else on a row scrolls the page. */
function Rows({ lists, onOrder, onOff }: { lists: HomeList[]; onOrder: (ids: string[]) => void; onOff: (l: HomeList) => void }) {
  const move = (from: number, to: number) => {
    if (to < 0 || to >= lists.length || to === from) return;
    const ids = lists.map((l) => l.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    onOrder(ids);
  };
  const { drag, grab } = useDrag(move);
  return (
    <ul className={CARD}>
      {lists.map((l, i) => {
        const held = drag?.from === i, shift = shiftOf(drag, i);
        return (
          <li key={l.id} style={drag && (shift || held) ? { transform: `translateY(${shift}px)` } : undefined}
            className={`flex min-h-[62px] items-center border-b border-line last:border-b-0 ${held ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
            <Turn on name={l.name} onClick={() => onOff(l)} />
            <Name list={l} />
            {lists.length > 1 && (
              <button type="button" aria-label={`Move ${l.name}, number ${i + 1} of ${lists.length}. Use the arrow keys`} onPointerDown={(e) => grab(e, i)}
                onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) { e.preventDefault(); move(i, i + by); } }}
                className="flex min-h-[62px] w-12 shrink-0 cursor-grab touch-none select-none items-center justify-center text-mut"><DotsSixVertical size={22} weight="bold" aria-hidden /></button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Turn({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) {
  const word = on ? `Take ${name} off Home` : `Put ${name} on Home`, Icon = on ? Minus : Plus;
  return (
    <button type="button" aria-label={word} title={on ? "Take off Home" : "Put on Home"} onClick={onClick} className="flex min-h-[62px] w-12 shrink-0 items-center justify-center">
      <span className={`inline-flex size-6 items-center justify-center rounded-full ${on ? "bg-off text-ink" : "bg-[var(--b2)] text-white"}`}><Icon size={13} weight="bold" aria-hidden /></span>
    </button>
  );
}

function Name({ list: l, dim = false }: { list: HomeList; dim?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3.5">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} />
      <span className={`min-w-0 flex-1 py-2 font-medium leading-snug ${dim ? "text-mut" : ""}`}>
        <span className="line-clamp-2">{l.name}</span>
        {l.parts && l.parts.length > 0 && <span className="block truncate text-sm font-normal text-mut">{l.parts.map((p) => p.name).join(", ")}</span>}
      </span>
    </span>
  );
}
