"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { MagnifyingGlass, type Icon } from "@phosphor-icons/react";
import { logThings, type LogThing, type LogThings } from "@/app/log-actions";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { category } from "@/lib/categories";
import { logDate } from "@/lib/log-lines";
import { dropNoted, pickNoted, useNoted, type Noted as Name } from "@/lib/waiting";

/** Something that needs the person, small above the tabs. */
export function NoticePill({ icon: I, bad = false, onClick, children }: { icon: Icon; bad?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" data-waiting aria-haspopup="dialog" onClick={onClick}
      className="glass fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+76px)] left-4 z-20 inline-flex min-h-11 max-w-[calc(100vw-32px)] items-center gap-2 rounded-full pl-3 pr-4 text-[15px] font-medium desk:bottom-6 desk:left-6">
      <I size={20} weight="bold" className={`shrink-0 ${bad ? "text-[var(--motor-deep)]" : "text-acc"}`} aria-hidden /><span className="truncate">{children}</span>
    </button>
  );
}

/** On Home: the names written down without a connection, to pick the right thing for, one by one. */
export function Noted() {
  const names = useNoted();
  const [open, setOpen] = useState(false), [later, setLater] = useState<string[]>([]);
  const left = names.filter((n) => !later.includes(n.key)), n = left[0];
  if (!names.length) return null;
  const close = () => { setOpen(false); setLater([]); };
  return (
    <>
      <NoticePill icon={MagnifyingGlass} onClick={() => setOpen(true)}>{names.length === 1 ? `Find \u201c${names[0].name}\u201d` : `${names.length} names to find`}</NoticePill>
      {open && n && <Sheet title="Which one is it?" onClose={close}><Pick key={n.key} n={n} onDone={() => { if (left.length === 1) close(); }} onSkip={left.length > 1 ? () => setLater([...later, n.key]) : undefined} /></Sheet>}
    </>
  );
}

function Pick({ n, onDone, onSkip }: { n: Name; onDone: () => void; onSkip?: () => void }) {
  const [q, setQ] = useState(n.name), [again, setAgain] = useState(0);
  const [got, setGot] = useState<{ key: string; data: LogThings | null } | null>(null);
  const find = q.trim(), key = `${find}|${again}`;
  useEffect(() => {
    if (find.length < 2) return;
    let gone = false;
    const t = setTimeout(async () => { const data = await logThings(find, null).catch(() => null); if (!gone) setGot({ key, data }); }, 220);
    return () => { gone = true; clearTimeout(t); };
  }, [key, find]);
  const data = got?.data, things = data ? [...data.mine, ...data.others] : [];
  const l = n.log, when = l?.year ? logDate({ year: l.year, month: l.month ?? null, day: l.day ?? null }) : null;
  const pick = (t: LogThing) => {
    const ok = pickNoted(n, { id: t.id, name: t.name, another: t.logged && t.repeatable });
    if (ok) onDone();
    showToast(ok ? { title: `${t.name} is logged` } : { title: "Couldn\u2019t log it", line: "This device has no room left to keep it" });
  };
  return (
    <>
      <p className="px-1 pb-3 text-[15px] text-mut [overflow-wrap:anywhere]">You wrote down {[`\u201c${n.name}\u201d`, when, l?.note].filter(Boolean).join(" \u00b7 ")}</p>
      <label className="flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 text-mut focus-within:border-acc">
        <MagnifyingGlass size={20} className="shrink-0" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" enterKeyHint="search" placeholder="Search by another name" aria-label="Search by another name"
          className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut" />
      </label>
      <div aria-live="polite" aria-busy={got?.key !== key} className="mt-2 min-h-44">
        {find.length < 2 ? null : !got ? <div role="status" aria-label="Loading" className="h-44 animate-pulse rounded-card bg-segb/60" />
          : !data ? <p className="flex min-h-14 items-center justify-between gap-3 px-1 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => setAgain(again + 1)} className="min-h-11 font-medium text-acc">Try again</button></p>
          : !things.length ? <p className="px-1 py-3 text-[15px] text-mut">Nothing found. Try another name, or add it to <Link href="/make" className="font-medium text-acc">a list of your own</Link>.</p>
          : (
            <>
              {data.close && <h3 className="px-1 py-2 text-sm font-medium text-mut">Nothing is called that. Did you mean:</h3>}
              <ul>
                {things.map((t) => (
                  <li key={t.id} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => pick(t)} className="flex min-h-[54px] w-full items-center gap-3 px-1 py-2 text-left">
                      <CategoryTile categoryKey={t.type} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 font-medium leading-snug">{t.name}</span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-mut">{t.type !== "country" && <Flag code={t.country} size={14} />}<span className="truncate">{[category(t.type).label, t.logged ? "Logged before" : null].filter(Boolean).join(" \u00b7 ")}</span></span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
      </div>
      <div className="mt-3 flex justify-between gap-3 border-t border-line pt-1.5">
        <button type="button" onClick={() => { dropNoted(n.key); onDone(); }} className="min-h-11 px-1 text-[15px] font-medium text-[var(--motor-deep)]">Remove what I wrote</button>
        {onSkip && <button type="button" onClick={onSkip} className="min-h-11 px-1 text-[15px] font-medium text-acc">Skip</button>}
      </div>
    </>
  );
}
