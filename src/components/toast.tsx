"use client";

import { useEffect, useState } from "react";

export type ToastMsg = { title: string; line?: string; done?: number; total?: number; action?: { label: string; run: () => void } };

/** Shows the light glass message for 2.4 s, or 5 s when there is something to tap. Call from any client component. */
export function showToast(msg: ToastMsg) {
  window.dispatchEvent(new CustomEvent<ToastMsg>("pp-toast", { detail: msg }));
}

export function Toaster() {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      const next = (e as CustomEvent<ToastMsg>).detail;
      setMsg(next);
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), next.action ? 5000 : 2400);
    };
    window.addEventListener("pp-toast", on);
    return () => { window.removeEventListener("pp-toast", on); clearTimeout(t); };
  }, []);
  if (!msg) return null;
  const p = msg.total ? Math.min(100, Math.round(((msg.done ?? 0) / msg.total) * 100)) : null;
  return (
    <div role="status" aria-live="polite"
      className="toast fixed inset-x-4 bottom-28 z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-card px-4 py-3 desk:bottom-8">
      {p != null && (
        <span aria-hidden className="tn relative grid size-9 shrink-0 place-items-center rounded-full text-[10px] font-semibold tabular-nums"
          style={{ "--p": `${p}%` } as React.CSSProperties}>
          <span className="relative">{msg.done}</span>
        </span>
      )}
      <span className="min-w-0">
        <span className="block font-medium">{msg.title}</span>
        {msg.line && <span className="m block truncate text-sm">{msg.line}</span>}
      </span>
      {msg.action && (
        <button type="button" onClick={() => { msg.action?.run(); setMsg(null); }}
          className="-my-2 -mr-2 ml-auto min-h-11 shrink-0 rounded-full px-3 font-medium text-acc hover:bg-segb">{msg.action.label}</button>
      )}
    </div>
  );
}
