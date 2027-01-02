import type { CSSProperties, ReactNode } from "react";
import { isClosed } from "@/lib/closed";
import { Sponsored } from "@/components/sponsored";
import Link from "next/link";
import { APP_NAME } from "@/lib/site";
import { countWord, hueVars, listLook, plural } from "@/lib/categories";
import { rowOf } from "@/lib/data";
import { listMap, pointsMap } from "@/lib/geo";
import { photoUrl } from "@/lib/images";
import type { OpenList } from "@/lib/own-lists-data";
import { ListMap, StillMap } from "@/components/list-map";
import { Row, type RowList } from "@/components/list-row";
import { CountOpen, KeepBar, MapBox, MapPill, OpenTicking, ReportLink, SaveBar, ShareButton } from "@/components/open/open-ticking";
import { Round } from "@/components/profile/round";

/** "your visits", "your films": what somebody keeps track of on such a list. */
export function trackWord(category: string | null, word: string | null): string {
  if (countWord(category, word) === "visited") return "visits";
  const many = plural(category, 2);
  return many === "things" ? "progress" : many;
}

/**
 * How a list looks to who comes in by its link, on a phone and a computer alike (Alex, 2 Jan 2027): a letter. Its name large on the soft colour
 * of the list, small who made it, and then one white sheet with everything on it. No photo on top and nothing of the app around it.
 */
function Letter({ hue, top, by, maker, photo, name, line, paid, asks, map, rows, foot, bar }: { hue: string; top: ReactNode; by: string; maker: string | null; photo: string | null; name: string; line: string | null; paid: boolean; /** They are asked to do it together. */ asks: boolean; /** A button and, once it is open, the map. */ map: { pill: ReactNode; box: ReactNode }; rows: ReactNode; foot: ReactNode; bar: ReactNode }) {
  const who = <><Round name={by} username={maker ?? undefined} photo={photo} size={26} /><span className="min-w-0 truncate text-[15px] text-mut">by <b className="font-semibold text-ink">{by}</b></span></>, at = "flex min-h-11 min-w-0 items-center gap-2";
  return (
    <div data-own-hue data-split style={{ "--wash": hue } as CSSProperties} className="-mx-4 -mt-4 min-h-dvh bg-[linear-gradient(180deg,var(--wash),transparent_520px)] bg-no-repeat px-4 pb-32 pt-4 desk:-mx-6 desk:-mt-6 desk:rounded-[24px] desk:pt-6">
      <div className="mx-auto max-w-[640px] [--edge:transparent]">
        {top}
        <header className="pb-8 pt-10 text-center desk:pb-10 desk:pt-14">
          <h1 className="text-balance font-display text-[36px] font-bold leading-[1.08] tracking-[-0.04em] hyphens-auto [overflow-wrap:anywhere] desk:text-[56px]">{name}</h1>
          {line && <p className="mx-auto mt-3 max-w-[480px] text-balance text-[17px] text-mut desk:mt-4 desk:text-lg">{line}</p>}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
            {maker ? <Link href={`/u/${maker}`} className={at}>{who}</Link> : <span className={at}>{who}</span>}{map.pill}
          </div>
          {asks && <p className="mt-2 text-[15px] text-mut">You see what the others ticked, and they see yours</p>}
          {paid && <p className="mt-1"><Sponsored /></p>}
        </header>
        <div className="rounded-[32px] bg-[var(--c0)] p-4 shadow-[0_18px_60px_rgba(40,25,110,.10)] [--card:var(--c0)] desk:p-6">{map.box}{rows}</div>
        {foot}
      </div>
      {bar}
    </div>
  );
}

/** For who has no account. `code`: they came in through a secret link. */
export function OpenView({ list, code = null, signedIn = false, preview = null }: { /** You made it and only look: where Back goes. */ preview?: string | null; list: OpenList; code?: string | null; /** They have an account and only join. */ signedIn?: boolean }) {
  const { rows, total } = list.page, large = list.visual && !list.together, { points, count } = list.points, countries = list.category === "country";
  const map = countries ? listMap(rows.map((r) => ({ done: false, country: r.country })), { aspect: 1.6 }) : count >= 2 && count > total / 2 ? pointsMap(points, 1.6) : null;
  const forRows: RowList = { id: list.id, categoryKey: list.category, ranked: list.numbers && rows.some((r) => r.rank != null), wide: total > 99, byYear: false, few: null, same: null, photos: list.photos, open: true, letter: true, guide: large, word: list.word };
  const path = code ? `/s/${code}` : list.path, shut = rows.filter((r) => isClosed(r.closed, r.reopens)).map((r) => r.id), info = { shut, face: { categoryKey: list.category, look: { icon: list.icon, hue: list.hue } }, id: preview ? `preview-${list.id}` : list.id, name: list.name, path, code, total: total - shut.length, things: rows.map((r) => r.id), done: rows.filter((r) => r.done).map((r) => r.id), signedIn, word: countWord(list.category, list.word), track: trackWord(list.category, list.word), together: list.together };
  const box = map && <MapBox>{code || preview ? <div className="aspect-[3/2] overflow-hidden rounded-map bg-[var(--sea)]"><StillMap map={map} label={list.name} /></div> : <ListMap map={map} listId={list.id} part={null} done={0} shapes={countries} label={list.name} className="aspect-[3/2]" />}</MapBox>;
  const link = "inline-flex min-h-11 items-center px-3";
  return (
    <OpenTicking list={info}>
      {!preview && !code && <CountOpen id={list.id} />}
      <Letter hue={hueVars(listLook(list.category, { icon: list.icon, hue: list.hue }).hue).tint} by={list.by} maker={list.maker?.username ?? null} photo={photoUrl(list.maker?.photo)} name={list.name} line={list.description} paid={list.paid} asks={!!list.together}
        top={<div className="flex items-center justify-between gap-3">{preview ? <Link href={preview} className="inline-flex min-h-11 items-center font-semibold text-acc">Back to editing</Link> : <><Link href="/explore" className="font-display text-[21px] font-semibold lowercase tracking-[-0.03em]">{APP_NAME}</Link><ShareButton path={path} name={list.name} /></>}</div>}
        map={{ pill: <>{map && <MapPill />}{signedIn && !preview && <SaveBar list={info} look="follow" />}</>, box }}
        rows={<ul className={large ? "grid gap-9 desk:gap-11" : "-mx-4 desk:-mx-2"}>{rows.map((r, i) => <Row key={r.id} r={rowOf(r)} list={forRows} i={i} />)}</ul>}
        foot={preview ? null : <div className="mt-6 flex justify-center gap-1 text-sm text-mut">{signedIn ? <span className={link}>{list.by} sees who follows</span> : <Link href="/explore" className={link}>Other lists</Link>}{!code && <ReportLink id={list.id} />}</div>}
        bar={preview ? null : <KeepBar list={info} />} />
    </OpenTicking>
  );
}
