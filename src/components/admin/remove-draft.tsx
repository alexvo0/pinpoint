"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { X } from "@phosphor-icons/react";
import { removeDraft } from "@/app/admin/draft-actions";
import { button } from "@/components/admin/draft-parts";
import { When } from "@/components/admin/when";
import { Panel } from "@/components/panel";

type Which = { id: string; name: string; kind: "new" | "update" };

/** Takes a waiting list, or an update, off To review. It asks first, because it stands beside "Put live". */
export function RemoveDraft({ draft: d, small }: { draft: Which; small?: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false), [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const away = () => start(async () => {
    const r = await removeDraft(d.id, true).catch(() => ({ error: "No connection. Try again." }));
    if (r.error) return setError(r.error);
    setAsking(false);
    if (!small) router.push("/admin");
  });
  return (<>
    {small ? <button type="button" aria-label={`Remove ${d.name}`} onClick={() => setAsking(true)} className="inline-flex size-12 shrink-0 items-center justify-center text-mut hover:text-ink"><X size={18} aria-hidden /></button>
      : <button type="button" onClick={() => setAsking(true)} className={button.secondary}>Remove</button>}
    {asking && (
      <Panel shown onClose={() => setAsking(false)} aria-labelledby="remove-q">
        <div className="p-5 pt-2 desk:pt-5">
          <h2 id="remove-q" className="mb-2 font-display text-[22px] font-semibold tracking-[-0.02em]">{d.kind === "update" ? `Remove this update of ${d.name}?` : `Remove ${d.name}?`}</h2>
          <p className="mb-5 text-mut">You can put it back under Removed.</p>
          {error && <p role="alert" className="mb-2 text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => setAsking(false)} className={button.secondary}>Cancel</button>
            <button type="button" disabled={busy} onClick={away} className={button.primary}>Remove</button>
          </div>
        </div>
      </Panel>
    )}
  </>);
}

export function PutBack({ id }: { id: string }) {
  const [busy, start] = useTransition(), [error, setError] = useState<string | null>(null);
  return (<>
    {error && <span role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</span>}
    <button type="button" disabled={busy} className={`${button.secondary} shrink-0`} onClick={() => start(async () => { setError((await removeDraft(id, false).catch(() => ({ error: "No connection. Try again." }))).error); })}>Put back</button>
  </>);
}

/** At the bottom of the page of a list that was removed. */
export const RemovedBar = ({ draft: d }: { draft: { id: string; removed_at?: string | null } }) => (
  <div className="flex items-center justify-between gap-4"><div><p className="font-semibold">Removed</p>{d.removed_at && <p className="text-sm text-mut"><When at={d.removed_at} /></p>}</div><PutBack id={d.id} /></div>
);
