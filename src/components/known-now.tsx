"use client";

import { useId, useRef, useState, useTransition } from "react";
import { X } from "@phosphor-icons/react";
import { joinKnown } from "@/app/own-list-actions";
import { CategoryIcon } from "@/components/icon";
import { Panel } from "@/components/panel";
import { LINE } from "@/components/through";
import { showToast } from "@/components/toast";
import { category, hueVars } from "@/lib/categories";
import type { Known } from "@/lib/own-lists";
import { APP_NAME } from "@/lib/site";

const some = (names: string[]) => names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;

/** On your own list: what you typed yourself is on Pinpoint now. One tap makes yours the same as ours, what you untick stays apart for good. */
export function KnownLine({ listId, known }: { listId: string; known: Known[] }) {
  const ref = useRef<HTMLDialogElement>(null), title = useId();
  const [off, setOff] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const one = known.length === 1;
  const yes = known.filter((k) => !off.includes(k.id)).map((k) => k.id);
  const save = () => start(async () => {
    setError(null);
    const r = await joinKnown(listId, yes, off).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    ref.current?.close();
    showToast({ title: yes.length ? "Joined. Your logs came along" : "Kept as you typed them" });
  });
  return (
    <div className={`mt-4 ${LINE}`}>
      <p className="min-w-0 flex-1"><b className="block font-semibold">{one ? `We have this ${category(known[0].type).label.toLowerCase()} now` : `We have ${known.length} of these now`}</b>
        <span className="line-clamp-2 text-sm">{some(known.map((k) => k.name))}</span></p>
      <button type="button" onClick={() => ref.current?.showModal()} className="min-h-11 px-4 font-semibold">Look</button>
      <Panel ref={ref} aria-labelledby={title} className="text-ink">
        <div className="p-5 pt-2 desk:pt-5">
        <div className="flex items-start gap-3">
          <h2 id={title} className="min-w-0 flex-1 font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">{one ? "Is this the one you mean?" : "Are these the ones you mean?"}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} /></button>
        </div>
        <p className="mt-1 text-sm text-mut">You typed {one ? "it" : "them"} before {APP_NAME} had {one ? "it" : "them"}. Your logs, venues and dates come along.</p>
        <ul className="mt-3 max-h-[50dvh] divide-y divide-cl overflow-y-auto rounded-card border border-edge bg-card">
          {known.map((k) => {
            const look = hueVars(category(k.type).hue);
            return (
              <li key={k.id}>
                <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2">
                  <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-tick" style={{ background: look.tint, color: look.deep }}><CategoryIcon name={category(k.type).icon} size={18} /></span>
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{k.name}</span>
                    {k.typed !== k.name && <span className="block truncate text-sm text-mut">You typed {k.typed}</span>}</span>
                  <input type="checkbox" className="box" checked={!off.includes(k.id)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((x) => x !== k.id) : [...o, k.id]))} />
                </label>
              </li>
            );
          })}
        </ul>
        {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        <button type="button" disabled={pending} onClick={save} className="btn mt-4 min-h-12 w-full rounded-tabs px-5 disabled:opacity-50">
          {!yes.length ? (one ? "No, another one" : "No, others") : off.length ? `Yes, these ${yes.length}` : one ? "Yes, this one" : "Yes, all of them"}</button>
        </div>
      </Panel>
    </div>
  );
}
