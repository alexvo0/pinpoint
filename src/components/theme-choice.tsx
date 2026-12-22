"use client";

import { useSyncExternalStore } from "react";

type Theme = "system" | "light" | "dark";
const KEY = "theme";

function read(): Theme {
  try { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : "system"; } catch { return "system"; }
}
const listeners = new Set<() => void>();
function subscribe(f: () => void) { listeners.add(f); return () => listeners.delete(f); }

/** Light, Dark or the device's choice. Kept on this device; applied as a class on <html>. */
export function ThemeChoice() {
  const theme = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  const set = (t: Theme) => {
    try { if (t === "system") localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* private mode */ }
    const c = document.documentElement.classList;
    c.remove("light", "dark");
    if (t !== "system") c.add(t);
    listeners.forEach((f) => f());
  };
  const opts: { key: Theme; label: string }[] = [
    { key: "system", label: "Same as device" }, { key: "light", label: "Light" }, { key: "dark", label: "Dark" },
  ];
  return (
    <div role="radiogroup" aria-label="Look" className="grid grid-cols-3 gap-1 rounded-full border border-cl bg-segb p-1">
      {opts.map((o) => (
        <button key={o.key} type="button" role="radio" aria-checked={theme === o.key} onClick={() => set(o.key)}
          className={`min-h-10 rounded-full px-2 text-sm font-medium ${theme === o.key ? "bg-sel text-ink shadow-sm" : "text-mut"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
