import Link from "next/link";
import { secondary } from "@/components/admin/ui";

type Keep = Record<string, string | null>;
const to = (base: string, p: Keep) => {
  const s = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1]));
  return s.size ? `${base}?${s}` : base;
};

export function Chips({ base, keep, name, items, on }: { base: string; keep: Keep; name: string; items: readonly (readonly [string, string])[]; on: string }) {
  return (
    <div className="-mx-4 my-3 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
      {items.map(([k, label], i) => (
        <Link key={k} replace scroll={false} href={to(base, { ...keep, [name]: i ? k : null })} aria-current={k === on ? "true" : undefined}
          className={`inline-flex min-h-10 shrink-0 items-center rounded-tile px-3.5 text-[15px] font-medium ${k === on ? "bg-segb text-ink" : "text-mut hover:text-ink"}`}>{label}</Link>
      ))}
    </div>
  );
}

export function Pager({ base, keep, page, size, total }: { base: string; keep: Keep; page: number; size: number; total: number }) {
  if (total <= size) return null;
  const at = (p: number) => to(base, { ...keep, p: p ? String(p) : null });
  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      {page > 0 ? <Link href={at(page - 1)} className={secondary}>Back</Link> : <span />}
      <span className="text-sm text-mut">{(page * size + 1).toLocaleString("en")} to {Math.min(total, (page + 1) * size).toLocaleString("en")} of {total.toLocaleString("en")}</span>
      {(page + 1) * size < total ? <Link href={at(page + 1)} className={secondary}>Next</Link> : <span />}
    </div>
  );
}
