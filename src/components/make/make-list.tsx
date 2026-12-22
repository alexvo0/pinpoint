"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "@phosphor-icons/react";
import { makeList } from "@/app/own-list-actions";
import { guessCategory, type CategoryOption, type Pick } from "@/lib/own-lists";
import { AddThings, Line } from "@/components/make/add-things";
import { CategorySelect, LogDetails, WhoSees } from "@/components/make/parts";
import { CategoryTile } from "@/components/icon";
import { showToast } from "@/components/toast";

const keyOf = (p: Pick) => p.id ?? `new ${p.name.toLowerCase()}`;

export function MakeList({ options }: { options: CategoryOption[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  // Follows the things on the list until the maker chooses one.
  const [chosen, setChosen] = useState<string | null>(null);
  const [details, setDetails] = useState<string[]>([]);
  const [pasting, setPasting] = useState(false);
  const [isPublic, setPublic] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const category = chosen ?? guessCategory(picks.flatMap((p) => (p.id === undefined ? [] : [p.type])), options);
  const on = new Set(picks.map(keyOf));

  const save = () => start(async () => {
    setError(null);
    const r = await makeList({ name, category, picks, isPublic, details }).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    showToast({ title: "Your list is ready", line: isPublic ? "It is in Explore now" : "Only you see it" });
    router.push(`/l/${r.data.slug}`);
    // The page can stay in memory after you leave it: the next list starts empty.
    setName(""); setPicks([]); setChosen(null); setPublic(false); setDetails([]);
  });

  return (
    <>
      <Link href="/explore" aria-label="Close" className="-ml-3 mb-2 inline-flex size-11 items-center justify-center rounded-full text-mut hover:bg-segb"><X size={22} aria-hidden /></Link>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Name your list" aria-label="Name of your list" autoFocus autoComplete="off"
        className="w-full border-b border-cl bg-transparent pb-2 font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] outline-none placeholder:text-mut focus-visible:border-acc focus-visible:outline-none" />
      <div className="mt-5">
        <AddThings has={(p) => on.has(keyOf(p))} pending={pending} onPaste={setPasting}
          onAdd={(more) => setPicks((old) => { const have = new Set(old.map(keyOf)); return [...old, ...more.filter((p) => !have.has(keyOf(p)) && have.add(keyOf(p)))]; })} />
      </div>
      {picks.length > 0 && (
        <section className="mt-5" aria-labelledby="on-it">
          <h2 id="on-it" className="mb-2 text-sm font-medium text-mut">{picks.length} on your list</h2>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {picks.map((p) => (
              <li key={keyOf(p)} className="flex min-h-14 items-center gap-3 border-b border-line pl-4 pr-1 last:border-b-0">
                <CategoryTile categoryKey={p.id === undefined ? category : p.type} size={32} />
                {p.id === undefined ? <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{p.name}</span><span className="block text-sm text-mut">New</span></span> : <Line p={p} />}
                <button type="button" aria-label={`Take ${p.name} off`} onClick={() => setPicks((old) => old.filter((x) => keyOf(x) !== keyOf(p)))}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mut hover:bg-segb"><X size={18} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={pasting ? "hidden" : "mt-6 grid gap-5"}>
        <div><span className="mb-1.5 block text-sm font-medium text-mut">Category</span><CategorySelect value={category} options={options} onChange={setChosen} /></div>
        <LogDetails category={options.find((o) => o.key === category)} value={details} onChange={setDetails} />
        <div>
          <WhoSees value={isPublic} onChange={setPublic} />
          <p className="mt-2 text-sm text-mut">{isPublic ? "It shows in Explore and in search, with your name behind the three dots." : "You can open it up later."}</p>
        </div>
        {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        <button type="button" onClick={save} disabled={pending || !name.trim() || (isPublic && !picks.length)} className="btn px-5 disabled:opacity-50">{pending ? "Making your list" : "Make this list"}</button>
      </div>
    </>
  );
}
