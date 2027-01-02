import { Fragment } from "react";
import Link from "next/link";
import { PieceBadge } from "@/components/badge";
import { CategoryIcon } from "@/components/icon";
import { countWord, hueVars, listLook, type ListLook } from "@/lib/categories";
import { MadeBy, type Person } from "@/components/profile/round";
import type { PinnedFact } from "@/lib/list-facts";
import type { ProfileList } from "@/lib/profile";
import { isShort, showsTotal } from "@/lib/total";
import type { Pinned } from "@/lib/profile-layout";

const n = (v: number) => v.toLocaleString("en");

/** A finished list: a filled diamond in the category's colour. */
export function Badge({ categoryKey, look, size = 66, year }: { categoryKey: string | null; look?: ListLook | null; size?: number; /** Up to which year, on a list with new ones every year. */ year?: number | null }) {
  const v = hueVars(listLook(categoryKey, look).hue);
  const badge = (
    <span aria-hidden className="inline-grid shrink-0 rotate-45 scale-[.8] place-items-center rounded-[33%] text-white"
      style={{
        width: size, height: size,
        background: `linear-gradient(135deg, color-mix(in srgb, ${v.mid} 55%, #fff), ${v.mid} 48%, color-mix(in srgb, ${v.mid} 62%, #20244a))`,
        boxShadow: `inset 0 0 0 3px rgba(255,255,255,.5), 0 8px 18px color-mix(in srgb, ${v.mid} 40%, transparent)`,
      }}>
      <span className="-rotate-45"><CategoryIcon name={listLook(categoryKey, look).icon} size={Math.round(size * 0.45)} weight="fill" /></span>
    </span>
  );
  return year ? <span className="relative inline-flex shrink-0">{badge}<span aria-hidden className="absolute left-1/2 -translate-x-1/2 rounded-full bg-ink font-semibold leading-none text-bg" style={{ bottom: -size * 0.06, padding: `${size * 0.045}px ${size * 0.1}px`, fontSize: Math.max(10, Math.round(size * 0.17)) }}>{year}</span></span> : badge;
}

/** A list on its way: the category icon in a ring that fades in towards a dot at where you are. */
function PinRing({ list, size = 68 }: { list: ProfileList; size?: number }) {
  const v = hueVars(listLook(list.categoryKey, list.look).hue);
  const p = list.total && list.done ? Math.max(0.03, Math.min(list.done / list.total, 1)) : 0;
  const a = p * 2 * Math.PI, r = size / 2 - 4.5, dot = 10;
  return (
    <span aria-hidden className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size, color: v.deep }}>
      <span className="absolute inset-[2px] rounded-full" style={{
        background: `conic-gradient(color-mix(in srgb, ${v.mid} 35%, var(--rg)), ${v.mid} ${p * 100}%, var(--rg) 0)`,
        mask: "radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4.5px))",
        WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4.5px))",
      }} />
      {p > 0 && <span className="absolute rounded-full border-2 border-card" style={{
        width: dot, height: dot, background: v.mid,
        left: size / 2 + r * Math.sin(a) - dot / 2, top: size / 2 - r * Math.cos(a) - dot / 2,
      }} />}
      <CategoryIcon name={listLook(list.categoryKey, list.look).icon} size={30} />
    </span>
  );
}

/** A list without a total: its icon in a thin line that is always whole. */
function PinPlain({ list }: { list: ProfileList }) {
  const look = listLook(list.categoryKey, list.look);
  return (
    <span aria-hidden className="grid size-[62px] place-items-center rounded-full border border-mut/45" style={{ color: hueVars(look.hue).deep }}>
      <CategoryIcon name={look.icon} size={30} />
    </span>
  );
}

function ListFace({ list, done, who }: { list: ProfileList; done: boolean; who: Person }) {
  return (
    <>
      <span className="relative grid h-[72px] w-[72px] place-items-center">{done ? <Badge categoryKey={list.categoryKey} look={list.look} year={list.year} /> : isShort(list, list.rule) ? <PieceBadge done={list.done} total={list.total} categoryKey={list.categoryKey} look={list.look} size={76} /> : showsTotal(list, list.rule) ? <PinRing list={list} /> : <PinPlain list={list} />}{list.rule.made && <MadeBy who={who} size={24} className="-right-0.5 bottom-0" />}</span>
      <span className="mt-1.5 line-clamp-2 max-w-full font-medium break-words">{list.name}</span>
      <span className="mt-0.5 text-mut">
        {done && list.done >= list.total ? `All ${n(list.total)}` : !list.total ? `${n(list.done)} so far` : showsTotal(list, list.rule) ? `${n(list.done)} of ${n(list.total)}` : `${n(list.done)} ${countWord(list.categoryKey, list.word)}`}
      </span>
    </>
  );
}

/** The edge of a stamp: a rectangle with half rounds bitten out of every side. */
function perforated(w: number, h: number, across: number, down: number, r: number) {
  const x = w / across, y = h / down;
  const side = (count: number, bite: string) => Array.from({ length: count }, () => bite).join("");
  return `M0 0${side(across, `h${x / 2 - r}a${r} ${r} 0 0 0 ${2 * r} 0h${x / 2 - r}`)}${side(down, `v${y / 2 - r}a${r} ${r} 0 0 0 0 ${2 * r}v${y / 2 - r}`)}`
    + `${side(across, `h${r - x / 2}a${r} ${r} 0 0 0 ${-2 * r} 0h${r - x / 2}`)}${side(down, `v${r - y / 2}a${r} ${r} 0 0 0 0 ${-2 * r}v${r - y / 2}`)}Z`;
}
export const STAMP = perforated(80, 72, 9, 8, 2.5);

/** A fact is a stamp, so it never looks like a list on its way (ring) or a finished one (diamond). The unit stands small below the number. */
function Stamp({ fact: f }: { fact: PinnedFact }) {
  const look = listLook(f.list.categoryKey, f.list.look), v = hueVars(look.hue);
  const [, value, unit] = /^(.*\d) (km|m)$/.exec(f.value) ?? [null, f.value, null];
  const size = value.length > 8 ? "text-[13px]" : value.length > 5 ? "text-[17px]" : value.length > 3 ? "text-[21px]" : "text-[27px]";
  return (
    <span className="relative grid h-[72px] w-20 place-items-center">
      <svg aria-hidden width="80" height="72" className="absolute inset-0"><path d={STAMP} fill={v.mid} /></svg>
      <span className="relative flex h-[58px] w-[66px] flex-col items-center justify-center gap-1 rounded-[3px]" style={{ background: v.tint, color: v.deep }}>
        <CategoryIcon name={look.icon} size={unit ? 15 : 18} weight="fill" />
        <span className={`whitespace-nowrap font-display font-semibold leading-none tracking-[-0.04em] ${size}`}>{value}</span>
        {unit && <span className="-mt-0.5 text-[11px] font-medium leading-none">{unit}</span>}
      </span>
    </span>
  );
}

function FactFace({ fact: f }: { fact: PinnedFact }) {
  return (
    <>
      <Stamp fact={f} />
      <span className="mt-1.5 line-clamp-2 max-w-full font-medium break-words first-letter:uppercase">{f.label}</span>
      <span className="mt-0.5 line-clamp-2 max-w-full text-mut break-words">{f.list.name}</span>
    </>
  );
}

export const PIN_BOX = "w-[84px] shrink-0 desk:w-[88px]", PIN_LOOK = "flex w-full flex-col items-center rounded-tile text-center text-[13px] leading-tight";
/** How a pin looks, on the profile and while it is dragged there. `who`: whose profile it is, for the lists they made. */
export const PinFace = ({ pin: p, who }: { pin: Pinned; who: Person }) => (p.list ? <ListFace list={p.list} done={p.done} who={who} /> : <FactFace fact={p.fact} />);

/** One row (Alex, 22 Dec): in the order somebody chose; else (`line`) badges of finished lists, a line, then the lists on their way and facts. */
export function PinRow({ pins, line, who }: { pins: Pinned[]; line: boolean; who: Person }) {
  const turn = line ? pins.findIndex((p) => !p.done) : 0;
  return (
    <ul aria-label="Pinned" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:px-0 desk:pt-1">
      {pins.map((p, i) => (
        <Fragment key={p.key}>
          {i > 0 && i === turn && <li role="presentation" className="mx-1.5 w-px shrink-0 bg-cl" />}
          <li className={`${PIN_BOX} desk:w-auto desk:min-w-[88px] desk:max-w-[150px] desk:flex-1`}><Link href={`/l/${(p.list ?? p.fact.list).slug}`} className={`${PIN_LOOK} focus-visible:-outline-offset-2`}><PinFace pin={p} who={who} /></Link></li>
        </Fragment>
      ))}
    </ul>
  );
}
