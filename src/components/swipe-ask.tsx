"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/profile/sheet";
import type { Held } from "@/lib/own-lists";

const asked = new Map<string, Promise<Held | null>>();
/** Asks who has your list, as soon as it starts moving, so the answer is mostly there when the finger lets go. Null: no answer. */
export const askHeld = (id: string) => void asked.set(id, fetch("/held", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
  .then((r) => (r.ok ? (r.json() as Promise<Held>) : null)).catch(() => null));
/** That answer, once: the next time it is asked again. */
export function heldOf(id: string): Promise<Held | null> {
  if (!asked.has(id)) askHeld(id);
  const answer = asked.get(id)!;
  asked.delete(id);
  return answer;
}

/** Why your list can't just be deleted: "12 people follow it". Null when nobody else has it. */
const heldBy = ({ followers: f, helpers: h }: Held) => f ? `${f.toLocaleString("en")} ${f === 1 ? "person follows" : "people follow"} it` : h ? `${h.toLocaleString("en")} ${h === 1 ? "person helps" : "people help"} with it` : null;

/** Your own list, swiped away: delete it, or say that it stays because others have it (Alex, 29 Dec 2026). */
export function AskDelete({ name, held, onDelete, onOther, onClose }: { name: string; held: Promise<Held | null>; onDelete: () => void; /** Not when it stands there already. */ onOther?: () => void; onClose: () => void }) {
  const [now, setNow] = useState<Held | null | undefined>();
  useEffect(() => { let on = true; void held.then((h) => { if (on) setNow(h); }); return () => { on = false; }; }, [held]);
  const why = now && heldBy(now);
  if (now === null) return <Sheet title={name} sub="Check your connection and try again" onClose={onClose}>{null}</Sheet>;
  if (!now) return <Sheet title={name} sub={"\u00a0"} onClose={onClose}><div className="mt-2 pb-1"><span className="block h-12 animate-pulse rounded-button bg-off" /></div></Sheet>;
  return why
    ? <Ask title="This list stays" sub={`${why}, so it won\u2019t be deleted`} yes={onOther ? "Move to Other lists" : "OK"} onYes={onOther ?? (() => {})} onClose={onClose} />
    : <Ask title={`Delete ${name}?`} sub="What you logged stays" yes="Delete list" goes onYes={onDelete} onClose={onClose} />;
}

/** One question with one button. `goes`: it takes something away. The pop-up closes first, so a message stands on the page. */
export function Ask({ title, sub, yes, goes, onYes, onClose }: { title: string; sub: string; yes: string; goes?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      <div className="mt-2 pb-1">
        <button type="button" onClick={(e) => { e.currentTarget.closest("dialog")?.close(); onYes(); }}
          className={`flex min-h-12 w-full items-center justify-center ${goes ? "rounded-button bg-bad font-semibold text-card" : "btn"}`}>{yes}</button>
      </div>
    </Sheet>
  );
}
