import type { ComponentProps } from "react";

export const check = "size-5 accent-[var(--acc)]";
export const inputClass = "min-h-11 w-full rounded-tabs border border-cl bg-card px-3 text-base text-ink placeholder:text-mut";
export const primary = "btn inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-5 disabled:opacity-50";
export const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-cl bg-card px-4 font-medium disabled:opacity-50";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">{label}</span>{children}</label>;
}
export function Card({ className = "", ...p }: ComponentProps<"div">) {
  return <div className={`rounded-card border border-cl bg-card ${className}`} {...p} />;
}

const TONE = { green: "nature", violet: "", amber: "cycling", grey: "any" } as const;
export function Pill({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  const h = TONE[tone];
  return (
    <span className="inline-block whitespace-nowrap rounded-[9px] px-2 py-0.5 text-sm font-medium"
      style={h ? { background: `var(--${h}-tint)`, color: `var(--${h}-deep)` } : { background: "var(--tint)", color: "var(--tk)" }}>
      {children}
    </span>
  );
}
/** One word for where a list stands. */
export function ListState({ live, review }: { live: boolean; review: string }) {
  if (review === "waiting") return <Pill tone="violet">Waiting for you</Pill>;
  if (review === "declined") return <Pill tone="grey">Not approved</Pill>;
  if (live && review === "unchecked") return <Pill tone="amber">Live, not checked</Pill>;
  return live ? <Pill tone="green">Live</Pill> : <Pill tone="amber">Draft</Pill>;
}
