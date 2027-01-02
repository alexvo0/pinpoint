import type { ReactNode } from "react";
import Link from "next/link";
import { MapTrifold } from "@phosphor-icons/react/dist/ssr";
import { CategoryTile } from "@/components/icon";
import { StillMap } from "@/components/list-map";
import { listMap } from "@/lib/geo";
import { getDiary, getMyBeen } from "@/lib/profile";

const CARD = "block overflow-hidden rounded-[20px] bg-[var(--c0)] shadow-[0_4px_18px_rgba(60,40,150,.07)]";
const num = (n: number) => n.toLocaleString("en");

/** The soft column at the right of a page on a computer. */
export const SideColumn = ({ children }: { children: ReactNode }) => <div className="hidden w-[316px] shrink-0 space-y-6 rounded-r-[24px] bg-[var(--side)] p-5 desk:block wider:w-[400px] wider:p-6">{children}</div>;

/** Every country you ticked, on top of the right column of Home (Alex, 1 Jan 2027). */
export async function YourMap() {
  const been = await getMyBeen(), map = been?.codes.length ? listMap(been.codes.map((country) => ({ done: true, country })), { aspect: 1.25 }) : null;
  if (!been || !map) return null;
  const inside = (
    <>
      <span className="block aspect-[1.25] overflow-hidden bg-[var(--sea)]"><StillMap map={map} label="Where you’ve been" spills /></span>
      <span className="flex min-h-12 items-center justify-between px-4 text-[14.5px]">
        <span><b>{num(been.codes.length)}</b> <span className="text-mut">{been.codes.length === 1 ? "country" : "countries"}</span>
          {been.cities > 0 && <><b className="ml-3">{num(been.cities)}</b> <span className="text-mut">{been.cities === 1 ? "city" : "cities"}</span></>}</span>
        {been.slug && <MapTrifold size={19} className="text-acc" aria-hidden />}
      </span>
    </>
  );
  return <section aria-label="Where you’ve been">{been.slug ? <Link href={`/l/${been.slug}`} className={CARD}>{inside}</Link> : <div className={CARD}>{inside}</div>}</section>;
}

/** Your last logs, a few lines. */
export async function DiaryNow({ n = 8 }: { n?: number }) {
  const { rows } = await getDiary({ limit: n });
  return rows.length > 0 && (
    <section aria-labelledby="home-diary" className="px-1">
      <div className="mb-1.5 flex items-center justify-between"><h2 id="home-diary" className="font-display text-[18px] font-bold tracking-[-0.02em]">Diary</h2><Link href="/diary" className="tap-tall text-sm font-medium text-acc">See all</Link></div>
      <ul>{rows.map((r) => (
        <li key={r.id}><Link href={`/e/${r.entityId}/${r.slug}`} className="-mx-2 flex min-h-[46px] items-center gap-3 rounded-[12px] px-2 hover:bg-ink/5">
          <CategoryTile categoryKey={r.type} size={30} /><span className="min-w-0 flex-1 truncate text-[14px] font-medium">{r.name}</span><span className="shrink-0 text-[13px] text-mut">{r.shortDate ?? r.year}</span>
        </Link></li>
      ))}</ul>
    </section>
  );
}
export const SideLoading = () => <div role="status" aria-label="Loading" className="animate-pulse space-y-6"><span className="block aspect-[1.05] rounded-[20px] bg-off/60" /><span className="block h-64 rounded-[20px] bg-off/40" /></div>;
