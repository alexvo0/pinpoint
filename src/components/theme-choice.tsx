"use client";

import { useSyncExternalStore } from "react";
import { currentLook, LOOK_KEY, type Look } from "@/lib/look";

const listeners = new Set<() => void>();
function subscribe(f: () => void) { listeners.add(f); return () => listeners.delete(f); }

/** Light, Dark or the device's choice. Phones start dark. Kept on this device; applied as a class on <html>. */
export function ThemeChoice() {
  const theme = useSyncExternalStore(subscribe, currentLook, () => null);
  const set = (t: Look) => {
    try { localStorage.setItem(LOOK_KEY, t); } catch { /* private mode: it lasts until the page is loaded again */ }
    window.applyLook?.(t);
    listeners.forEach((f) => f());
  };
  const opts: { key: Look; label: string }[] = [
    { key: "system", label: "Device" }, { key: "light", label: "Light" }, { key: "dark", label: "Dark" },
  ];
  return (
    <div role="radiogroup" aria-label="Look" className="grid grid-cols-3 gap-1 rounded-full border border-cl bg-segb p-1">
      {opts.map((o) => (
        <button key={o.key} type="button" role="radio" aria-checked={theme === o.key} onClick={() => set(o.key)}
          className={`relative min-h-9 rounded-full after:absolute after:-inset-y-1 after:inset-x-0 px-1 text-sm font-medium ${theme === o.key ? "bg-sel text-ink shadow-sm" : "text-mut"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
