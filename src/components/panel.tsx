"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/**
 * Every panel in the app: floating, the page behind it dark, a grip to pull it down with a finger. The look is `.panel`
 * in globals.css. Open it with `ref.current.showModal()`, or give `shown` to open it as soon as it is mounted.
 */
export function Panel({ shown, className = "", children, ref: outer, onClose, ...rest }: ComponentProps<"dialog"> & { shown?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  const pull = useRef<{ y: number; at: number } | null>(null);
  useEffect(() => { if (shown && !box.current?.open) box.current?.showModal(); }, [shown]);
  // A link inside a panel leads to another page while this one is kept, hidden, for the way back. An open panel on a hidden page
  // still blocks every tap, so it closes then.
  useEffect(() => {
    const el = box.current;
    return () => { setTimeout(() => { if (el?.isConnected && el.open && !el.getClientRects().length) el.close(); }); };
  }, []);

  const move = (y: number) => {
    const el = box.current;
    if (el) el.style.transform = y ? `translateY(${Math.max(0, y)}px)` : "";
  };
  return (
    <dialog {...rest} className={`panel ${className}`}
      // React also calls this for a panel opened from this one: closing that must leave this one open.
      onClose={(e) => { if (e.target === e.currentTarget) onClose?.(e); }}
      ref={(el) => { box.current = el; if (typeof outer === "function") outer(el); else if (outer) outer.current = el; }}
      onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <div aria-hidden className="panel-grip"
        onPointerDown={(e) => { pull.current = { y: e.clientY, at: e.timeStamp }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (pull.current) move(e.clientY - pull.current.y); }}
        onPointerCancel={() => { pull.current = null; move(0); }}
        onPointerUp={(e) => {
          const p = pull.current;
          pull.current = null;
          if (!p) return;
          const y = e.clientY - p.y;
          move(0);
          // Far enough, or a quick flick.
          if (y > 90 || (y > 24 && y / (e.timeStamp - p.at) > 0.5)) box.current?.close();
        }} />
      {children}
    </dialog>
  );
}
