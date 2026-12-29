"use client";

import Link from "next/link";
import { useState } from "react";
import { CaretDown, CaretRight, CheckCircle, Database, FloppyDisk, Gauge, PuzzlePiece, WarningCircle, WarningOctagon } from "@phosphor-icons/react";
import { Card } from "@/components/admin/ui";
import { When } from "@/components/admin/when";
import { CategoryTile } from "@/components/icon";
import { AREAS, gapText, ROOM, SCREENS, seconds, thingsOf, under, verdict, WHY, type Area, type Health, type HealthPart, type Pace, type PartKey, type State } from "@/lib/health-text";

const ICON = { errors: WarningOctagon, speed: Gauge, gaps: PuzzlePiece, storage: Database, copy: FloppyDisk };
const HUE: Record<State, string> = { good: "nature", look: "cycling", bad: "motor" };
const num = (n: number) => n.toLocaleString("en");
const colours = (s: State) => ({ background: `var(--${HUE[s]}-tint)`, color: `var(--${HUE[s]}-deep)` });

/** One small square per day, the newest on the right. */
function Days({ days }: { days: (State | null)[] }) {
  const known = days.filter(Boolean).length;
  return (
    <span role="img" aria-label={`${days.filter((d) => d === "good").length} of the last ${known} days were good`} className="flex gap-[3px]">
      {days.map((d, i) => <span key={i} className="h-5 min-w-1.5 flex-1 rounded-[4px]" style={{ background: d ? `var(--${HUE[d]}-mid)` : "var(--rg)", opacity: d === "good" ? 0.55 : 1 }} />)}
    </span>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-4 py-2 text-mut">{children}</p>;

function Failures({ h }: { h: Health }) {
  if (!h.failures.length) return <Empty>No errors.</Empty>;
  return (
    <><ul>{h.failures.map((f) => (
      <li key={f.id} className="flex items-baseline gap-3 border-t border-line px-4 py-2.5 first:border-t-0">
        <span className="min-w-0 flex-1"><span className="block font-medium">{AREAS[f.area]}</span><span className="block text-sm text-mut">{WHY[f.why]}</span></span>
        <span className="shrink-0 text-sm text-mut"><When at={f.at} /></span>
      </li>))}</ul>
      {h.failed > h.failures.length && <Empty>The newest {h.failures.length} of {num(h.failed)}.</Empty>}</>
  );
}
function Speed({ h }: { h: Health }) {
  if (!h.areas.length) return <Empty>Nothing counted yet.</Empty>;
  const order = Object.keys(AREAS) as Area[];
  return (
    <table className="w-full text-left tabular-nums">
      <thead className="text-sm text-mut"><tr>
        <th className="px-4 pb-2 font-normal">Answers for</th><th className="pb-2 text-right font-normal">Average</th><th className="px-4 pb-2 text-right font-normal">Over 1 s</th>
        <th className="hidden pb-2 pr-4 text-right font-normal sm:table-cell">Longest</th>
      </tr></thead>
      <tbody>{[...h.areas].sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area)).map((r) => (
        <tr key={r.area} className="border-t border-line">
          <td className="px-4 py-2.5 font-medium">{AREAS[r.area]}</td><td className="text-right">{r.avg === null ? "" : seconds(r.avg)}</td>
          <td className="px-4 text-right"><span className={r.slow > r.calls * 0.1 ? "font-semibold text-[var(--cycling-deep)]" : ""}>{num(r.slow)}</span><span className="text-mut"> of {num(r.calls)}</span></td>
          <td className="hidden pr-4 text-right text-mut sm:table-cell">{r.longest === null ? "" : seconds(r.longest)}</td>
        </tr>))}
      </tbody>
    </table>
  );
}
/** What people wait after a tap, measured on their own phone. */
function Screens({ pace }: { pace: Pace[] }) {
  const order = Object.keys(SCREENS) as Pace["area"][];
  return (
    <table className="mt-4 w-full border-t border-line text-left tabular-nums">
      <thead className="text-sm text-mut"><tr>
        <th className="px-4 pb-2 pt-3 font-normal">After a tap, 7 days</th><th className="pt-3 pb-2 text-right font-normal">Shows</th><th className="px-4 pb-2 pt-3 text-right font-normal">All there</th>
        <th className="hidden pb-2 pr-4 pt-3 text-right font-normal sm:table-cell">9 of 10</th>
      </tr></thead>
      <tbody>{[...pace].sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area)).map((r) => (
        <tr key={r.area} className="border-t border-line">
          <td className="px-4 py-2.5"><span className="font-medium">{SCREENS[r.area]}</span> <span className="text-sm text-mut">{num(r.n)}</span></td>
          <td className="text-right">{under(r.shown)}</td><td className="px-4 text-right">{under(r.ready)}</td><td className="hidden pr-4 text-right text-mut sm:table-cell">{under(r.most)}</td>
        </tr>))}
      </tbody>
    </table>
  );
}
function Gaps({ h }: { h: Health }) {
  if (!h.gaps.length) return <Empty>Nothing is missing.</Empty>;
  return <ul>{h.gaps.map((g) => {
    const [what, so] = gapText(g.detail);
    return (
      <li key={g.type + g.detail} className="border-t border-line first:border-t-0">
        <Link href={`/admin/things?missing=${g.type}.${g.detail}`} className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-bg">
          <CategoryTile categoryKey={g.type} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3"><span className="truncate font-medium">{thingsOf(g.type)}</span>
              <span className="shrink-0 text-sm tabular-nums"><b className={`font-semibold ${g.look ? "text-[var(--cycling-deep)]" : ""}`}>{num(g.missing)}</b><span className="text-mut"> of {num(g.total)}</span></span></span>
            <span className="block text-sm text-mut">{what}. {so}</span>
          </span>
          <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
        </Link>
      </li>
    );
  })}</ul>;
}
function Fact({ name, value, full }: { name: string; value: React.ReactNode; full?: number }) {
  return (
    <li className="border-t border-line px-4 py-2.5 first:border-t-0">
      <span className="flex justify-between gap-3"><span className="font-medium">{name}</span><span className="text-right tabular-nums text-mut">{value}</span></span>
      {full !== undefined && <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-segb"><span className="block h-full rounded-full bg-[var(--nature-mid)]" style={{ width: `${Math.min(100, full * 100)}%` }} /></span>}
    </li>
  );
}
function Detail({ h, pace, part }: { h: Health; pace: Pace[]; part: PartKey }) {
  if (part === "errors") return <Failures h={h} />;
  if (part === "speed") return <><Speed h={h} />{pace.length > 0 && <Screens pace={pace} />}</>;
  if (part === "gaps") return <Gaps h={h} />;
  if (part === "storage") {
    return <ul><Fact name="Database" value={`${Math.round(h.db / 1e6)} of 500 MB`} full={h.db / ROOM.db} /><Fact name="Photos and copies" value={`${Math.round(h.files / 1e6)} MB of 1 GB`} full={h.files / ROOM.files} /></ul>;
  }
  return <ul><Fact name="Last copy" value={h.copy ? <When at={h.copy} /> : "None"} /><Fact name="Kept" value={`${h.copies}, each for 30 days`} /></ul>;
}

/** What needs somebody first; the rest folded below it. A tap on a row opens what is behind it. */
export function HealthView({ h, pace, parts }: { h: Health; pace: Pace[]; parts: HealthPart[] }) {
  const [open, setOpen] = useState<ReadonlySet<PartKey>>(new Set());
  const toggle = (k: PartKey) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const v = verdict(parts), Sign = v.state === "good" ? CheckCircle : WarningCircle;
  const rows = (some: HealthPart[]) => (
    <Card className="overflow-hidden"><ul>{some.map((p) => {
      const Icon = ICON[p.key], on = open.has(p.key);
      return (
        <li key={p.key} className="border-t border-line first:border-t-0">
          <button type="button" aria-expanded={on} onClick={() => toggle(p.key)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left">
            <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile" style={colours(p.state)}><Icon size={22} weight="duotone" /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">{p.name}</span><span className="block text-sm text-mut">{p.line}</span></span>
            <span className="hidden w-40 desk:block"><Days days={p.days} /></span>
            <span className="shrink-0 text-right font-semibold tabular-nums desk:min-w-16">{p.value}</span>
            <CaretDown size={16} aria-hidden className={`shrink-0 text-mut ${on ? "rotate-180" : ""}`} />
          </button>
          {on && <div className="border-t border-line bg-bg/50 py-3"><Detail h={h} pace={pace} part={p.key} /></div>}
        </li>
      );
    })}</ul></Card>
  );
  const off = parts.filter((p) => p.state !== "good"), good = parts.filter((p) => p.state === "good");
  return (
    <div className="max-w-[820px]">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Health</h1>
        <p className="text-sm text-mut">Since <When at={h.since} /></p>
      </div>
      <div className="mb-5 flex items-center gap-4 rounded-card px-5 py-5" style={colours(v.state)}>
        <Sign size={44} weight="duotone" aria-hidden className="shrink-0" />
        <div><p className="font-display text-[26px] font-semibold leading-[1.1] tracking-[-0.02em]">{v.title}</p><p className="mt-1">{v.line}</p></div>
      </div>
      {off.length > 0 && rows(off)}
      {off.length > 0 && good.length > 0 && <h2 className="mb-2 mt-6 text-sm font-medium text-mut">Fine</h2>}
      {good.length > 0 && rows(good)}
    </div>
  );
}
