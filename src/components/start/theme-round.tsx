import type { ReactNode } from "react";
import { Check } from "@phosphor-icons/react";

/** A round icon with its name on the first screen. */
export function ThemeRound({ name, on, dashed = false, style, onTap, children }: { name: string; on?: boolean; dashed?: boolean; style?: { background: string; color: string }; onTap: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onTap} className="group grid min-w-0 justify-items-center gap-2 rounded-tile text-sm font-medium focus-visible:outline-offset-4 short:gap-1.5">
      <span style={style} className={`relative inline-flex size-16 items-center justify-center rounded-full short:size-13 ${dashed ? "border border-dashed border-ring text-mut" : ""} ${on ? "shadow-[0_0_0_3px_var(--bg),0_0_0_5px_var(--acc)]" : ""}`}>
        {children}
        {on && <span aria-hidden className="absolute -right-1.5 -top-1 inline-flex size-6 items-center justify-center rounded-full bg-[var(--b2)] text-white"><Check size={14} weight="bold" /></span>}
      </span>
      <span className="max-w-full truncate">{name}</span>
    </button>
  );
}
