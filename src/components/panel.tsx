"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/**
 * Every panel in the app: floating, the page behind it dark, a grip to pull it down with a finger. The look is `.panel`
 * in globals.css. Open it with `ref.current.showModal()`, or give `shown` to open it as soon as it is mounted.
 */
export function Panel({ shown, className = "", children, ref: outer, ...rest }: ComponentProps<"dialog"> & { shown?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  const pull = useRef<{ y: number; at: number } | null>(null);
  useEffect(() => { if (shown && !box.current?.open) box.current?.showModal(); }, [shown]);

  const move = (y: number) => {
    const el = box.current;
    if (el) el.style.transform = y ? `translateY(${Math.max(0, y)}px)` : "";
  };
  return (
    <dialog {...rest} className={`panel ${className}`}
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
