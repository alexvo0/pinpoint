import type { CSSProperties } from "react";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { ShareBadge } from "@/components/finished";
import { CategoryTile } from "@/components/icon";
import { Row, rowsClass, type RowList } from "@/components/list-row";
import { Badge } from "@/components/profile/pins";
import { countWord, hueVars, listLook } from "@/lib/categories";
import { getLeft, type getList } from "@/lib/data";
import { fewTitle, finishedLine } from "@/lib/finished";
import { listHref } from "@/lib/list-parts";
import { showsTotal } from "@/lib/total";

type List = NonNullable<Awaited<ReturnType<typeof getList>>>;
const n = (v: number) => v.toLocaleString("en");
export const hueOf = (list: Pick<List, "categoryKey" | "look">) => hueVars(listLook(list.categoryKey, list.look).hue).mid;
const HEAD = "mb-2 flex items-center justify-between gap-3 px-1 text-[15px] font-medium";

// White on it has to stay readable (4.5 to 1) in every colour, so the colour is no lighter than this.
/** On top of a finished list, in the colour of its category: the badge, how many and since when (Alex, 30 Dec 2026). */
export function FinishedCard({ list }: { list: List }) {
  const { count, badge, own } = list, all = count.done >= count.total;
  return (
    <div className="mt-3 flex items-center gap-3.5 rounded-card py-4 pl-4 pr-2 text-white" style={{ "--h": hueOf(list), background: "linear-gradient(120deg, color-mix(in srgb, var(--h) 55%, #20244a), color-mix(in srgb, var(--h) 34%, #171233))" } as CSSProperties}>
      <span className="-m-1 flex"><Badge categoryKey={list.categoryKey} look={list.look} size={64} year={badge?.year} /></span>
      <span className="min-w-0 flex-1">
        <span className="block whitespace-nowrap"><span className="font-display text-[36px] font-bold leading-none tracking-[-0.04em]">{n(count.done)}</span> {!all && showsTotal(count, list.rule) && `of ${n(count.total)} `}{countWord(list.categoryKey, list.word)}</span>
        <span className="mt-1 block text-sm">{finishedLine(count, badge)}</span>
      </span>
      <ShareBadge slug={list.slug} part={own?.part ?? null} name={own?.name ?? list.name} path={list.onlyMe || list.left ? null : own ? listHref(list.slug, own.part) : list.path} />
    </div>
  );
}

/** What to go on with: a list like this one that they are part of the way on. */
export async function NextList({ list }: { list: List }) {
  const l = await list.soon.next;
  return l && (
    <Link href={listHref(l.slug)} className="mt-3 flex min-h-16 items-center gap-3 rounded-card border border-edge bg-card px-4 focus-visible:-outline-offset-2">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} size={40} />
      <span className="min-w-0 flex-1 py-2"><span className="block text-sm text-mut">Next, {n(l.done)} of {n(l.total)} {countWord(l.categoryKey, l.word)}</span><span className="block truncate font-medium">{l.name}</span></span>
      <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
    </Link>
  );
}

/** The last few, or what came after somebody finished it, on top of the rest. `all`: where the others are. */
export async function FewLeft({ list, rows: forRows, all }: { list: List; rows: RowList; all: string }) {
  const rows = await list.soon.few;
  if (!rows?.length) return null;
  const title = fewTitle(list.count, list.badge);
  return (
    <section aria-label={title} className="mt-4">
      <p className={HEAD}><span>{title}</span>{list.toGo > rows.length && <Link href={all} scroll={false} className="tap-tall relative text-acc">See all</Link>}</p>
      <ul className={rowsClass()}>{rows.map((r, i) => <Row key={r.entityId} r={r} list={{ ...forRows, few: null, guide: false }} i={i} />)}</ul>
    </section>
  );
}
/** At the bottom of a list that changes with the years: what you logged and is no longer on it. */
export async function LeftRows({ list, rows: forRows }: { list: List; rows: RowList }) {
  const rows = await getLeft(list.id, !!list.sport);
  return rows.length > 0 && (
    <section aria-label="No longer on it" className="mt-5">
      <p className={HEAD}>No longer on it</p>
      <ul className={rowsClass()}>{rows.map((r, i) => <Row key={r.entityId} r={r} list={{ ...forRows, same: null, ranked: false, few: null, glow: undefined, own: false }} i={i} />)}</ul>
    </section>
  );
}
/** As high as the few that come, so nothing jumps. */
export const FewSoon = ({ n }: { n: number }) => <div aria-hidden className="mt-4"><div style={{ height: 31 + n * 57 }} /></div>;

/** Below the rest: closed for good or for now, so it isn't in the total. */
export const ClosedHead = () => <p className={`${HEAD} mt-5`}>Closed, doesn’t count</p>;
