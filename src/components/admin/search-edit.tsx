"use client";

import Link from "next/link";
import { EyeSlash, PushPin, X } from "@phosphor-icons/react";
import { saveSearch } from "@/app/admin/actions";
import { useAct } from "@/components/admin/shell";
import { QuerySearch } from "@/components/admin/query-search";
import { Card, inputClass, Pill } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import type { getSearchPage } from "@/lib/admin-search";

const small = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-tabs border border-cl bg-card px-3 text-sm font-medium disabled:opacity-50";
const hrefOf = (words: string) => `/admin/lists?f=search&q=${encodeURIComponent(words)}`;

/** What people see for a search and why, with two things to change: put a list first, or leave it out. Live at once, with undo. */
export function SearchEdit({ words, first, later, top, out, watch, watched, lists }: Awaited<ReturnType<typeof getSearchPage>>) {
  const { act, pending } = useAct();
  const say = (id: string, says: "first" | "not" | "watch", on: boolean, done: string) => act(() => saveSearch(words, id, says, on), done);
  const firstButton = (id: string, name: string) => top?.id === id
    ? <button type="button" disabled={pending} aria-pressed="true" onClick={() => say(id, "first", false, `${name} not first any more`)} className={`${small} !bg-tint text-tk`}><PushPin size={15} weight="fill" aria-hidden />First</button>
    : <button type="button" disabled={pending} aria-label={`Put ${name} first`} onClick={() => say(id, "first", true, `${name} first`)} className={small}><PushPin size={15} aria-hidden />Put first</button>;
  const outButton = (id: string, name: string) => <button type="button" disabled={pending} aria-label={`${name}: not here`} onClick={() => say(id, "not", true, `${name} left out`)} className={small}><EyeSlash size={15} aria-hidden />Not here</button>;
  const lead = first[0];
  return (
    <div className="max-w-[820px]">
      <div className="max-w-[420px]"><QuerySearch label="Search as in the app" /></div>
      {words.length > 1 && (
        <>
          <Card className="mt-3 overflow-hidden">
            <ul>
              {first.map((g, i) => (
                <li key={g.id} className="border-b border-line last:border-b-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                    <span className="w-4 text-sm tabular-nums text-mut">{i + 1}</span>
                    <CategoryTile categoryKey={g.categoryKey} look={g.look} size={32} />
                    <span className="min-w-0 flex-1 basis-28"><Link href={`/admin/lists/${g.id}`} className="block font-medium hover:underline">{g.name}</Link><span className="block text-sm text-mut">{g.why}</span></span>
                    <span className="flex gap-2">{(i > 0 || top?.id === g.id) && firstButton(g.id, g.name)}{outButton(g.id, g.name)}</span>
                  </div>
                  {g.parts.map((p) => (
                    <div key={p.id} className="ml-[88px] flex flex-wrap items-center gap-x-3 border-t border-line py-1.5 pr-4 text-sm">
                      <span className="min-w-0 flex-1 basis-28"><span className="block font-medium">{p.name}</span><span className="block text-mut">{p.why}</span></span>
                      {p.list && <span className="flex gap-2">{(i > 0 || top?.id === p.list) && firstButton(p.list, p.name)}{outButton(p.list, p.name)}</span>}
                    </div>
                  ))}
                  {g.more > 0 && <p className="ml-[88px] border-t border-line py-2 text-sm text-mut">{g.more} more {g.more === 1 ? "part" : "parts"}</p>}
                </li>
              ))}
              {!first.length && <li className="px-4 py-8 text-center text-mut">No lists found.</li>}
              {later.length > 0 && <li className="bg-bg/60 px-4 py-3 text-sm text-mut">Behind &ldquo;Show more&rdquo;: {later.join(", ")}</li>}
            </ul>
          </Card>
          {out.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-mut">Left out:
              {out.map((l) => <button key={l.id} type="button" disabled={pending} aria-label={`Bring back ${l.name}`} onClick={() => say(l.id, "not", false, `${l.name} back in`)} className={small}>{l.name}<X size={14} aria-hidden /></button>)}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select aria-label="Put another list first" value="" disabled={pending} className={`${inputClass} !w-auto max-w-full text-sm`}
              onChange={(e) => { const l = lists.find((x) => x.id === e.target.value); if (l) say(l.id, "first", true, `${l.name} first`); }}>
              <option value="">Put another list first</option>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            {watch ? <button type="button" disabled={pending} onClick={() => say(watch.id, "watch", false, "Not watched any more")} className={small}>Stop watching</button>
              : lead && <button type="button" disabled={pending} onClick={() => say(lead.id, "watch", true, "Watched")} className={small}>Watch this search</button>}
          </div>
        </>
      )}
      <h2 className="mb-2 mt-7 heading">Searches we watch</h2>
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-[15px]">
          <thead className="text-sm text-mut"><tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium"><th>Search</th><th>Should be first</th><th>Now first</th><th><span className="sr-only">State</span></th></tr></thead>
          <tbody>
            {watched.map((w) => (
              <tr key={w.words} className="border-t border-line [&>td]:px-4">
                <td className="font-medium"><Link href={hrefOf(w.words)} className="inline-flex min-h-11 items-center hover:underline">{w.words}</Link></td>
                <td>{w.want}</td><td className={w.right ? "text-mut" : ""}>{w.now}</td>
                <td className="text-right">{w.right ? <Pill tone="green">Right</Pill> : <Pill tone="amber">Look</Pill>}</td>
              </tr>
            ))}
            {!watched.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-mut">Nothing yet.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
