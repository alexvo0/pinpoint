"use client";

import { startTransition, useOptimistic } from "react";
import { DotsSixVertical } from "@phosphor-icons/react";
import { setHomeOrder, setHomeTheme, setListOnHome } from "@/app/actions";
import { CategoryTile } from "@/components/icon";
import { shiftOf, useDrag } from "@/components/make/drag";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import type { HomeList } from "@/lib/data";
import { groupByTheme, type HomeTheme } from "@/lib/home-themes";

/** Which lists Home shows and in what order, and which themes stand in the row above them. Every change is kept at once. */
export function HomeSetup({ lists: nowLists, themes: nowThemes }: { lists: HomeList[]; themes: HomeTheme[] }) {
  const [lists, setLists] = useOptimistic(nowLists);
  const [themes, setThemes] = useOptimistic(nowThemes);
  const save = (show: () => void, work: () => Promise<{ ok: boolean }>) => startTransition(async () => {
    show();
    const r = await work().catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= lists.length || to === from) return;
    const next = lists.filter((_, i) => i !== from);
    next.splice(to, 0, lists[from]);
    save(() => setLists(next), () => setHomeOrder(next.map((l) => l.id)));
  };
  const { drag, grab } = useDrag(move);

  const shown = lists.filter((l) => l.onHome);
  const inUse = (some: HomeTheme[]) => new Set(groupByTheme(shown, some).flatMap((g) => g.theme?.id ?? []));
  const on = inUse(themes);
  const toggle = (t: HomeTheme) => {
    const want = !on.has(t.id);
    // Without a choice of your own, would your lists say the same? Then there is nothing to remember.
    const plain = themes.map((x) => (x.id === t.id ? { ...x, shown: null } : x)), byLists = inUse(plain).has(t.id) === want;
    save(() => setThemes(byLists ? plain : themes.map((x) => (x.id === t.id ? { ...x, shown: want } : x))), () => setHomeTheme(t.id, want, byLists));
  };

  return (
    <>
      <p className="mt-2 px-1 text-[15px] text-mut">Off means you still follow the list and it still counts, but it stays away from Home.</p>
      <h2 className="mb-2 mt-5 px-1 text-sm font-medium text-mut">Lists, drag to change the order</h2>
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        {lists.map((l, i) => {
          const held = drag?.from === i, shift = shiftOf(drag, i);
          return (
            <li key={l.id} style={drag && (shift || held) ? { transform: `translateY(${shift}px)` } : undefined}
              className={`flex min-h-[62px] items-center border-b border-line pl-4 last:border-b-0 ${held ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
              <button type="button" role="switch" aria-checked={l.onHome} aria-label={`${l.name} on Home`} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3.5 text-left"
                onClick={() => save(() => setLists(lists.map((x) => (x.id === l.id ? { ...x, onHome: !l.onHome } : x))), () => setListOnHome(l.id, !l.onHome))}>
                <CategoryTile categoryKey={l.categoryKey} look={l.look} />
                <span className={`min-w-0 flex-1 py-2 font-medium leading-snug ${l.onHome ? "" : "text-mut"}`}>
                  <span className="line-clamp-2">{l.name}</span>
                  {l.parts && <span className="block truncate text-sm font-normal text-mut">{l.parts.map((p) => p.name).join(", ")}</span>}
                </span>
                <Switch on={l.onHome} />
              </button>
              <button type="button" aria-label={`Move ${l.name}, number ${i + 1} of ${lists.length}. Use the arrow keys`} onPointerDown={(e) => grab(e, i)}
                onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) { e.preventDefault(); move(i, i + by); } }}
                className="flex min-h-[62px] w-12 shrink-0 cursor-grab touch-none select-none items-center justify-center text-mut"><DotsSixVertical size={22} weight="bold" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
      <h2 className="mb-1 mt-7 px-1 text-sm font-medium text-mut">Your themes</h2>
      <p className="mb-2.5 px-1 text-[15px] text-mut">They follow from your lists. Tap to add one or take one off. Lists of a theme that is off stay on Home, under Other lists.</p>
      <div className="flex flex-wrap gap-2">
        {themes.map((t) => (
          <button key={t.id} type="button" aria-pressed={on.has(t.id)} onClick={() => toggle(t)}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-[15px] font-medium ${on.has(t.id) ? "border-ink bg-ink text-bg" : "border-cl bg-card text-ink"}`}>{t.name}</button>
        ))}
      </div>
    </>
  );
}
