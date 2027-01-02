"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { PieceBadge } from "@/components/badge";
import type { ListLook } from "@/lib/categories";

export type ToastMsg = { title: string; /** Small, above the title. */ above?: string; line?: string; done?: number; total?: number; /** A short list that moved, as its badge. */ badge?: { done: number; total: number; categoryKey: string | null; look: ListLook; year?: number | null }; action?: { label: string; run: () => void }; /** Longer on screen than usual, in ms: Undo of something large. */ stay?: number };

/** Shows the light glass message for 2.4 s, or 5 s when there is something to tap. Call from any client component. */
export function showToast(msg: ToastMsg) {
  window.dispatchEvent(new CustomEvent<ToastMsg>("pp-toast", { detail: msg }));
}

export function Toaster() {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  /** The pop-up that is open: it covers the rest of the page and takes every tap, so the message has to stand inside it. */
  const [over, setOver] = useState<Element | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      const next = (e as CustomEvent<ToastMsg>).detail;
      setMsg(next);
      setOver([...document.querySelectorAll("dialog:modal")].filter((d) => d.getClientRects().length).at(-1) ?? null);
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), next.stay ?? (next.action ? 5000 : 2400));
    };
    window.addEventListener("pp-toast", on);
    return () => { window.removeEventListener("pp-toast", on); clearTimeout(t); };
  }, []);
  if (!msg) return null;
  const p = msg.total ? Math.min(100, Math.round(((msg.done ?? 0) / msg.total) * 100)) : null;
  const said = (
    <div role="status" aria-live="polite"
      className={`toast mid fixed inset-x-4 ${over ? "bottom-20 desk:bottom-20" : "bottom-28 desk:bottom-8"} z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-card px-4 py-3`}>
      {msg.badge && <span className="-my-1.5 -ml-1.5 flex"><PieceBadge {...msg.badge} size={56} /></span>}
      {p != null && !msg.badge && (
        <span aria-hidden className="tn relative grid size-9 shrink-0 place-items-center rounded-full text-[10px] font-semibold tabular-nums"
          style={{ "--p": `${p}%` } as React.CSSProperties}>
          <span className="relative">{msg.done}</span>
        </span>
      )}
      <span className="min-w-0">
        {msg.above && <span className="m block text-sm">{msg.above}</span>}
        <span className="block font-medium">{msg.title}</span>
        {msg.line && <span className="m block truncate text-sm">{msg.line}</span>}
      </span>
      {msg.action && (
        <button type="button" onClick={() => { msg.action?.run(); setMsg(null); }}
          className="-my-2 -mr-2 ml-auto min-h-11 shrink-0 rounded-full px-3 font-medium text-acc hover:bg-segb">{msg.action.label}</button>
      )}
    </div>
  );
  return over?.isConnected ? createPortal(said, over) : said;
}
