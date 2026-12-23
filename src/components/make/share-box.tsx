"use client";

import { useState, useTransition } from "react";
import { Export, X } from "@phosphor-icons/react";
import { removePerson, setLink } from "@/app/own-list-actions";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import type { ListLinks } from "@/lib/own-lists";
import { sharePath } from "@/lib/share";

/** Links to your list, and the people who came in through one. */
export function ShareBox({ listId, name, isPublic, links }: { listId: string; name: string; isPublic: boolean; links: ListLinks }) {
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const no = () => ({ ok: false as const, error: "No connection. Try again." });
  const toggle = (kind: "look" | "add", on: boolean) => start(async () => {
    setError(null);
    const r = await setLink(listId, kind, on).catch(no);
    if (!r.ok) return setError(r.error);
    showToast({ title: on ? "The link works" : "The link is off", line: on ? "Send it to whoever you like" : "Who came in stays" });
  });
  const row = (kind: "look" | "add", title: string, line: string) => {
    const code = links[kind];
    return (
      <div className="border-b border-line pb-3 last:border-b-0 last:pb-0">
        <button type="button" role="switch" aria-checked={!!code} disabled={pending} onClick={() => toggle(kind, !code)} className="flex min-h-14 w-full items-center gap-3 text-left">
          <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-mut">{line}</span></span><Switch on={!!code} />
        </button>
        {code && <button type="button" onClick={() => sharePath(`/s/${code}`, name, kind === "add" ? "Whoever opens it can add things" : undefined)}
          className="mt-1 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-tint px-4 font-medium text-tk"><Export size={19} aria-hidden />Send this link</button>}
      </div>
    );
  };
  return (
    <section id="share" aria-label="Share this list" className="grid scroll-mt-24 gap-3 rounded-card border border-cl bg-card p-4">
      {!isPublic && row("look", "Link to look", "Whoever has it sees this list, also without an account")}
      {row("add", "Link to make it together", "Whoever has it can put things on this list")}
      {links.people.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-mut">Joined</h3>
          <ul>
            {links.people.map((p) => (
              <li key={p.id} className="flex min-h-11 items-center gap-2">
                <span className="min-w-0 flex-1 truncate"><span className="font-medium">{p.name}</span> <span className="text-sm text-mut">{p.can_add ? "adds things" : "looks"}</span></span>
                <button type="button" disabled={pending} aria-label={gone === p.id ? `Tap again to remove ${p.name}` : `Remove ${p.name}`} onBlur={() => setGone(null)}
                  onClick={() => (gone === p.id ? start(async () => { const r = await removePerson(listId, p.id).catch(no); setGone(null); if (!r.ok) setError(r.error); }) : setGone(p.id))}
                  className="-mr-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl px-2 text-sm font-medium text-mut hover:bg-segb">{gone === p.id ? <span className="text-[var(--motor-deep)]">Remove?</span> : <X size={17} aria-hidden />}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
    </section>
  );
}
