"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DotsSixVertical, X } from "@phosphor-icons/react";
import { makeList, sameList } from "@/app/own-list-actions";
import type { ListLook } from "@/lib/categories";
import { guessCategory, guessLook, pickKey, type CategoryOption, type Found, type Pick, type SameList, type Source } from "@/lib/own-lists";
import { AddThings, Line } from "@/components/make/add-things";
import { DRAG_MAX, shiftOf, useDrag } from "@/components/make/drag";
import { Advanced, CategorySelect, LogDetails, LookButton, ThemeChoice, WhoSees } from "@/components/make/parts";
import { Switch } from "@/components/switch";
import { LINE } from "@/components/through";
import { CategoryTile } from "@/components/icon";
import { showToast } from "@/components/toast";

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

const sourceHref = (s: Source) => {
  const q = new URLSearchParams({ ...(s.part && { part: s.part.id }), ...(s.fact && { fact: s.fact }) }).toString();
  return `/l/${s.slug}${q && `?${q}`}`;
};

export function MakeList({ options, themes, start: first, source = null }: { options: CategoryOption[]; themes: { key: string; name: string }[]; start: Found | null; source?: Source | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<Pick[]>(first ? [first] : []);
  // Follows the things on the list until the maker chooses one.
  const [chosen, setChosen] = useState<string | null>(null);
  const [own, setOwn] = useState<string[] | null>(null);
  const [about, setAbout] = useState("");
  const [ranked, setRanked] = useState(source !== null && !source.some);
  // The list to pick from, until they want to add anything else.
  const [from, setFrom] = useState(source);
  const [picked, setLook] = useState<ListLook | null>(null);
  const [details, setDetails] = useState<string[]>([]);
  const [pasting, setPasting] = useState(false);
  const [isPublic, setPublic] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const category = chosen ?? guessCategory(picks.flatMap((p) => p.type ?? []), options);
  const look = picked ?? guessLook(name, category);
  const same = useSame(picks.flatMap((p) => p.id ?? []));
  const on = new Set(picks.map(pickKey));

  const move = (from: number, to: number) => setPicks((old) => { const next = [...old]; next.splice(to, 0, ...next.splice(from, 1)); return next; });
  const { drag, grab } = useDrag(move);
  const drags = ranked && picks.length > 1 && picks.length <= DRAG_MAX;

  const save = () => start(async () => {
    setError(null);
    const r = await makeList({ name, category, picks, isPublic, details, ranked, fields: { description: about, themes: own, icon: look.icon, hue: look.hue } }).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    showToast({ title: "Your list is ready", line: isPublic ? "It is in Explore now" : "Only you see it" });
    router.push(picks.length ? `/make/${r.data.id}/tick` : `/l/${r.data.slug}`);
    // The page can stay in memory after you leave it: the next list starts empty.
    setName(""); setPicks([]); setChosen(null); setPublic(false); setDetails([]); setLook(null); setOwn(null); setAbout(""); setRanked(source !== null && !source.some); setFrom(source);
  });

  return (
    <>
      <Link href={source ? sourceHref(source) : "/explore"} aria-label="Close" className="-ml-3 -mt-2 inline-flex size-11 items-center justify-center rounded-full text-mut hover:bg-segb"><X size={22} aria-hidden /></Link>
      <div className="flex items-start gap-3.5">
      <LookButton category={category} look={look} onChange={setLook} />
      <div className="min-w-0 flex-1">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Name your list" aria-label="Name of your list" autoFocus={!source} autoComplete="off"
        className="w-full border-b border-cl bg-transparent pb-1 font-display text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] outline-none placeholder:text-mut focus-visible:border-acc focus-visible:outline-none" />
      <input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={500} placeholder="One line about it" aria-label="One line about it" autoComplete="off"
        className="mt-1 min-h-8 w-full bg-transparent text-base text-mut outline-none placeholder:text-mut focus-visible:text-ink focus-visible:outline-none" />
      </div>
      </div>
      <div className="mt-2.5">
        <AddThings from={from} onLeave={() => setFrom(null)} has={(p) => on.has(pickKey(p))} pending={pending} onPaste={setPasting}
          onAdd={(more) => setPicks((old) => { const have = new Set(old.map(pickKey)); return [...old, ...more.filter((p) => !have.has(pickKey(p)) && have.add(pickKey(p)))]; })} />
      </div>
      {same && (
        <Link href={`/l/${same.slug}${same.part ? `?part=${same.part}` : ""}`} className={`mt-4 ${LINE} pr-4`}>
          <span className="min-w-0 flex-1"><b className="block font-semibold">We have this already</b>
            <span className="text-sm">{same.name}{same.part_name && ` in ${same.part_name}`}, all {same.total.toLocaleString("en")}</span></span>
          <span className="font-semibold">Look</span>
        </Link>
      )}
      {picks.length > 0 && (
        <section className="mt-3" aria-labelledby="on-it">
          <h2 id="on-it" className="mb-1 text-sm font-medium text-mut">{picks.length} on your list</h2>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {picks.map((p, i) => (
              <li key={pickKey(p)} style={drags && (shiftOf(drag, i) || drag?.from === i) ? { transform: `translateY(${shiftOf(drag, i)}px)` } : undefined}
                className={`flex min-h-14 items-center gap-3 border-b border-line pr-1 last:border-b-0 ${drags ? "" : "pl-4"} ${drag?.from === i ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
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
                <CategoryTile categoryKey={p.type ?? category} size={32} />
                {p.id === undefined ? <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{p.name}</span><span className="block truncate text-sm text-mut">{p.place ? [p.place.address, p.place.city].filter(Boolean).join(", ") || "New, on the map" : "New"}</span></span> : <Line p={p} />}
                <button type="button" aria-label={`Take ${p.name} off`} onClick={() => setPicks((old) => old.filter((x) => pickKey(x) !== pickKey(p)))}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mut hover:bg-segb"><X size={18} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={pasting ? "hidden" : "mt-4 grid gap-3.5"}>
        <ThemeChoice themes={themes} category={options.find((o) => o.key === category)} own={own} onChange={setOwn} />
        <div>
          <WhoSees value={isPublic} onChange={setPublic} />
          {isPublic && <p className="mt-1 text-[13px] text-mut">It shows in Explore and in search, with your name behind the three dots.</p>}
        </div>
        <Advanced>
          <button type="button" role="switch" aria-checked={ranked} onClick={() => setRanked(!ranked)} className="flex min-h-10 w-full items-center gap-3 text-left">
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">Number the things</span>
              <span className="block text-[13px] text-mut">{ranked && picks.length > 1 && drags ? "Drag them into order above" : "For a ranking, such as a top 10"}</span></span><Switch on={ranked} />
          </button>
          <LogDetails category={options.find((o) => o.key === category)} value={details} onChange={setDetails} />
          <CategorySelect value={category} options={options} onChange={setChosen} />
        </Advanced>
        {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        <button type="button" onClick={save} disabled={pending || !name.trim() || (isPublic && !picks.length)} className="btn px-5 disabled:opacity-50">{pending ? "Making your list" : "Make this list"}</button>
      </div>
    </>
  );
}
