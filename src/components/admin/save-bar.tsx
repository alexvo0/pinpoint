"use client";

import { useEffect, useRef, useState } from "react";
import { Bar } from "@/components/admin/draft-parts";
import { useAct } from "@/components/admin/shell";
import { primary, secondary } from "@/components/admin/ui";

/**
 * Save floats at the bottom of every page to edit on, and only once something is changed (Alex, 31 Dec 2026). It says what
 * is changed. A link away asks first; Ctrl or Cmd with S saves. `form` is the form that it sends, so what is required is still asked.
 */
export function SaveBar({ form, changes, back, why }: { form: string; /** Names of what is changed. */ changes: string[]; /** Puts everything back. */ back: () => void; /** Why it can't be saved yet. */ why?: string | null }) {
  const { pending } = useAct();
  const [to, setTo] = useState<string | null>(null), leaving = useRef(false);
  const any = changes.length > 0;
  useEffect(() => {
    if (!any) return;
    const away = (e: BeforeUnloadEvent) => { if (!leaving.current) e.preventDefault(); };
    const tap = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || leaving.current || "leave" in a.dataset || a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey || e.button || a.href === location.href) return;
      e.preventDefault(); e.stopPropagation();
      setTo(a.href);
    };
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); (document.getElementById(form) as HTMLFormElement | null)?.requestSubmit(); }
    };
    window.addEventListener("beforeunload", away); document.addEventListener("click", tap, true); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("beforeunload", away); document.removeEventListener("click", tap, true); window.removeEventListener("keydown", key); };
  }, [any, form]);
  if (!any) return null;
  return (
    <Bar>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="font-semibold">{to ? "Leave without saving?" : changes.length === 1 ? "1 change" : `${changes.length} changes`}</p>
          <p className={`truncate text-sm ${why ? "text-[var(--motor-deep)]" : "text-mut"}`}>{why ?? changes.join(", ")}</p>
        </div>
        <span className="flex shrink-0 gap-2">
          {to ? <a data-leave href={to} onClick={() => { leaving.current = true; }} className={secondary}>Leave</a>
            : <button type="button" disabled={pending} onClick={back} className={secondary}>Undo</button>}
          <button type="submit" form={form} disabled={pending || !!why} onClick={() => setTo(null)} className={primary}>{pending ? "Saving" : "Save"}</button>
        </span>
      </div>
    </Bar>
  );
}
