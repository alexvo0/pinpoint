"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { X } from "@phosphor-icons/react";
import { noFollowAsk } from "@/app/actions";
import { failed } from "@/components/follow-button";
import { FollowSheet } from "@/components/follow-sheet";
import { CategoryTile } from "@/components/icon";
import { OVER_TABS } from "@/components/open/bar";
import { showToast } from "@/components/toast";
import { followList, followPart } from "@/components/way-sheet";
import type { AskList } from "@/lib/data";
import type { FollowChoices } from "@/lib/list-parts";

/** "No" said on this page, for as long as it doesn't know that from the server. */
const saidNo = new Set<string>();
export const said = (id: string) => saidNo.has(id);
/** Never asked again for these lists. The Follow button on a list stays. */
export function sayNo(ids: string[]) {
  ids.forEach((id) => saidNo.add(id));
  void noFollowAsk(ids).catch(() => {});
}

/** Follows a list, or the part of it that is open, asks what has to be asked first, and says that it is on Home. */
function useFollow({ id, name, part = null }: { id: string; name: string; part?: string | null }, onDone: () => void) {
  const router = useRouter(), path = usePathname();
  const [choices, setChoices] = useState<FollowChoices | null>(null), [busy, start] = useTransition();
  const done = () => { onDone(); showToast({ title: `${name} is on Home`, action: { label: "See it", run: () => router.push("/") } }); };
  const follow = () => start(async () => {
    type Answer = { ok: boolean; ask?: FollowChoices; stopped?: boolean };
    const r: Answer = await (part ? followPart(id, part, path) : followList(id, null, path)).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
    if (!r.ok) failed(); else if (r.ask) setChoices(r.ask); else if (!r.stopped) done();
  });
  return { busy, follow, sheet: choices && <FollowSheet listId={id} name={name} choices={choices} onClose={() => setChoices(null)} onSaved={done} /> };
}

const Cross = ({ onClick }: { onClick: () => void }) => <button type="button" onClick={onClick} aria-label="Don&rsquo;t follow" className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-mut after:absolute after:-inset-1"><X size={18} weight="bold" aria-hidden /></button>;

/** Above the tabs after a first tick on a list you don't follow, until you answer (Alex, 30 Dec 2026). Marked, so that no message about a badge covers it. */
export function FollowBar({ list, onDone, onNo }: { list: { id: string; name: string; part?: string | null; count: string }; onDone: () => void; onNo: () => void }) {
  const { busy, follow, sheet } = useFollow(list, onDone);
  return (
    <section data-follow-ask aria-label={`Follow ${list.name}?`} className={`mid fixed inset-x-4 z-30 mx-auto max-w-sm rounded-[30px] bg-tint shadow-xl ${OVER_TABS} desk:bottom-6`}>
      <div className="flex min-h-15 items-center gap-1 py-1.5 pl-5 pr-1.5">
        <p className="min-w-0 flex-1 leading-tight"><b className="block font-semibold [overflow-wrap:anywhere]">{list.name}</b><span role="status" className="text-sm text-mut">{list.count}</span></p>
        <Cross onClick={onNo} />
        <button type="button" disabled={busy} onClick={follow} className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-done px-5 text-[15px] font-semibold text-white disabled:opacity-60">Follow</button>
      </div>
      {sheet}
    </section>
  );
}

/** On the page of a thing, right after logging something that is on none of your lists: the lists it is on, the shortest first. */
export function FollowAsk({ lists, onClose }: { lists: AskList[]; onClose: () => void }) {
  const [followed, setFollowed] = useState<string[]>([]);
  return (
    <section data-follow-ask aria-labelledby="follow-ask" className="mt-4 rounded-card bg-tint px-4 pb-1 pt-1.5">
      <div className="flex items-center justify-between"><h2 id="follow-ask" className="font-semibold">Follow a list with it?</h2>
        <span className="-mr-2.5 flex"><Cross onClick={() => { if (!followed.length) sayNo(lists.map((l) => l.id)); onClose(); }} /></span></div>
      <ul>{lists.map((l) => <AskRow key={l.id} list={l} on={followed.includes(l.id)} onDone={() => setFollowed((f) => [...f, l.id])} />)}</ul>
    </section>
  );
}
export function AskRow({ list: l, on, onDone }: { list: AskList; on: boolean; onDone: () => void }) {
  const { busy, follow, sheet } = useFollow(l, onDone);
  return (
    <li className="flex min-h-[60px] items-center gap-3 border-b border-ink/8 last:border-b-0">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} size={40} />
      <p className="min-w-0 flex-1 py-2 leading-snug"><b className="line-clamp-2 text-[15px] font-medium">{l.name}</b><span className="text-sm text-mut">{l.count}</span></p>
      <button type="button" disabled={busy || on} onClick={follow} aria-label={`${on ? "Following" : "Follow"} ${l.name}`}
        className={`tap-tall relative inline-flex min-h-9 shrink-0 items-center rounded-full px-3.5 text-sm font-semibold ${on ? "bg-card text-mut" : "bg-done text-white"} ${busy ? "opacity-60" : ""}`}>{on ? "Following" : "Follow"}</button>
      {sheet}
    </li>
  );
}
