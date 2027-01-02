"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CaretDown, Check, NotePencil } from "@phosphor-icons/react";
import { chosenIn, homeChips, showChips } from "@/components/home-lists";
import { TODO } from "@/components/made-face";
import type { HomeList } from "@/lib/data";
import type { HomeLayout, HomeTheme } from "@/lib/home-themes";
import type { MadeCount } from "@/lib/made";
import { askMade, keptMade, onMade } from "@/lib/side";
import { isComputer } from "@/lib/row-open";

/** On a phone the title of Home is its menu: which themes you see, several at once if you like, and the lists you made (Alex, 2 Jan 2027). A computer has pills and the left column for that. */
export function HomeTitle({ signedIn, lists, themes, layout }: { signedIn: boolean; lists: HomeList[]; themes: HomeTheme[]; layout: HomeLayout }) {
  const sp = useSearchParams(), chips = homeChips(lists, themes, layout), chosen = chosenIn(chips, sp.get("show"));
  const [open, setOpen] = useState(false), [made, setMade] = useState<MadeCount | null>(null), box = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- what is kept can only be read here, before the first paint
  useLayoutEffect(() => { if (signedIn) setMade(keptMade()); }, [signedIn]);
  useEffect(() => onMade(setMade), []);
  // After the page, which never waits for it. On a computer the left column asks.
  useEffect(() => {
    if (!signedIn || isComputer()) return;
    const stop = new AbortController(), t = setTimeout(() => void askMade(stop.signal), 1200);
    return () => { clearTimeout(t); stop.abort(); };
  }, [signedIn]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const name = chosen.map((c) => c.name).join(", ") || "Your lists", todo = made?.todo ?? 0;
  if (!chips.length && !made?.lists) return <h1 id="my-lists" className="page-title">Your lists</h1>;
  const line = "flex min-h-[46px] w-full items-center gap-3 px-4 text-left";
  const shown = lists.filter((l) => l.onHome);
  return (
    <div ref={box} className="relative min-w-0">
      <h1 id="my-lists" className="page-title">
        <span className="hidden desk:inline">Your lists</span>
        <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex max-w-full items-center gap-2 desk:hidden">
          <span className="truncate">{name}</span>
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-segb"><CaretDown size={14} weight="bold" className={open ? "rotate-180" : ""} aria-hidden /></span>
          {todo > 0 && <span className="size-2 shrink-0 rounded-full bg-[#F0861F]"><span className="sr-only">, {todo} to do on lists you made</span></span>}
        </button>
      </h1>
      {open && (
        <div role="menu" aria-label="Your lists" className="absolute left-0 top-[calc(100%+8px)] z-40 w-[270px] rounded-[24px] border border-cl bg-card py-2 shadow-[0_18px_50px_rgba(30,20,80,.22)] desk:hidden">
          {chips.length > 0 && <>
            <button type="button" role="menuitemradio" aria-checked={!chosen.length} onClick={() => { showChips(sp, []); setOpen(false); }} className={`${line} justify-between font-semibold`}>All lists{!chosen.length && <Check size={18} weight="bold" className="text-acc" aria-hidden />}</button>
            {chips.map((c) => {
              const on = chosen.includes(c);
              return <button key={c.key} type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => showChips(sp, chips.filter((x) => (x === c ? !on : chosen.includes(x))).map((x) => x.key))} className={line}>
                <span aria-hidden className={`grid size-[22px] shrink-0 place-items-center rounded-[7px] border-2 ${on ? "border-acc bg-acc text-bg" : "border-ring"}`}>{on && <Check size={13} weight="bold" />}</span>
                <span className="min-w-0 flex-1 truncate">{c.name}</span><span className="text-[15px] tabular-nums text-mut">{shown.filter(c.has).length}</span></button>;
            })}
          </>}
          {!!made?.lists && <Link role="menuitem" href="/made" className={`${line} ${chips.length ? "mt-1.5 border-t border-line pt-1.5" : ""}`}><NotePencil size={20} className="shrink-0 text-mut" aria-hidden /><span className="flex-1">Made by you</span>{todo > 0 && <span className={TODO}>{todo} to do</span>}</Link>}
        </div>
      )}
    </div>
  );
}
