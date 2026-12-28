"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { FollowSheet } from "@/components/follow-sheet";
import { CategoryTile } from "@/components/icon";
import { showToast } from "@/components/toast";
import { followList } from "@/components/way-sheet";
import type { ListLook } from "@/lib/categories";
import type { FollowChoices } from "@/lib/list-parts";

export type AskList = { id: string; name: string; slug: string; total: number; categoryKey: string | null; look: ListLook };

/** Right after logging something that is on none of your lists: follow the list it is on? Yes opens that list, with this row lit. */
export function FollowAsk({ entityId, list, unsaved, onClose }: { entityId: string; list: AskList; /** Details are being filled in: stay here. */ unsaved: boolean; onClose: () => void }) {
  const router = useRouter(), path = usePathname();
  const [choices, setChoices] = useState<FollowChoices | null>(null);
  const [busy, start] = useTransition();
  const show = () => router.push(`/l/${list.slug}?lit=${entityId}`);
  const done = () => {
    onClose();
    if (unsaved) showToast({ title: `Following ${list.name}`, action: { label: "Show list", run: show } }); else show();
  };
  const follow = () => start(async () => {
    const r = await followList(list.id, null, path).catch((e: unknown) => { unstable_rethrow(e); return { ok: false, ask: undefined, stopped: false }; });
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    else if (r.ask) setChoices(r.ask);
    else if (!r.stopped) done();
  });
  return (
    <section aria-label={`Follow ${list.name}?`} className="mt-4 rounded-card border border-edge bg-card p-4">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={list.categoryKey} look={list.look} />
        <p className="min-w-0 flex-1"><b className="block font-semibold leading-snug">Follow {list.name}?</b><span className="text-sm text-mut">One of the {list.total.toLocaleString("en")} on this list</span></p>
      </div>
      <div className="mt-3 flex gap-2.5">
        <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-button bg-rg font-semibold">Not now</button>
        <button type="button" disabled={busy} onClick={follow} className="btn min-h-11! flex-1 disabled:opacity-60">Follow</button>
      </div>
      {choices && <FollowSheet listId={list.id} name={list.name} choices={choices} onClose={() => setChoices(null)} onSaved={done} />}
    </section>
  );
}
