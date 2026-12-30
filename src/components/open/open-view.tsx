import type { ReactNode } from "react";
import { isClosed } from "@/lib/closed";
import { Sponsored } from "@/components/sponsored";
import Link from "next/link";
import { APP_NAME } from "@/lib/site";
import { countWord, plural } from "@/lib/categories";
import { FEW, rowOf, type getList } from "@/lib/data";
import { listMap, pointsMap } from "@/lib/geo";
import { photoUrl } from "@/lib/images";
import type { OpenList } from "@/lib/own-lists-data";
import { BackButton } from "@/components/back-button";
import { FollowButton } from "@/components/follow-button";
import { ListMap, StillMap } from "@/components/list-map";
import { ListMenu } from "@/components/list-menu";
import { listPhoto } from "@/lib/own-lists";
import { Row, rowsClass, type RowList } from "@/components/list-row";
import { BAR, OVER_TABS } from "@/components/open/bar";
import { CountLine, CountOpen, GlassBar, MapBox, MapPill, OpenCount, OpenSmall, OpenTicking, ReportLink, SaveBar, ShareButton, SmallCount } from "@/components/open/open-ticking";
import { Round } from "@/components/profile/round";
import { showsTotal, usualTotal } from "@/lib/total";

type Mine = NonNullable<Awaited<ReturnType<typeof getList>>>;

/** "your visits", "your films": what somebody keeps track of on such a list. */
export function trackWord(category: string | null, word: string | null): string {
  if (countWord(category, word) === "visited") return "visits";
  const many = plural(category, 2);
  return many === "things" ? "progress" : many;
}

/** Its maker, the name, one line, and how far you are; the rows beside it on a computer (Alex, 27 Dec 2026). */
function Frame({ asks = false, top, by, maker, photo, name, line, paid, count, map, action, rows, foot }: { /** They are asked to do it together. */ asks?: boolean; top: ReactNode; by: string; maker: string | null; photo: string | null; name: string; line: string | null; paid: boolean; count: ReactNode; map: ReactNode; action: ReactNode; rows: ReactNode; foot?: ReactNode }) {
  const who = <><Round name={by} username={maker ?? undefined} photo={photo} size={36} /><span className="min-w-0 text-[15px] font-semibold">{by}{asks && <span className="font-normal text-mut"> asks you to do this together</span>}</span></>;
  return (
    <div className="pb-20 desk:mx-auto desk:grid desk:max-w-[1040px] desk:grid-cols-[360px_minmax(0,1fr)] desk:items-start desk:gap-12 desk:pb-10 desk:pt-4">
      <div className="desk:sticky desk:top-24">
        {top}
        <div className="mt-5">{maker ? <Link href={`/u/${maker}`} className="flex min-h-11 w-fit max-w-full items-center gap-2.5">{who}</Link> : <span className="flex min-h-11 items-center gap-2.5">{who}</span>}</div>
        <h1 className="mt-2 text-balance font-display text-[34px] font-semibold leading-[1.05] tracking-[-0.03em] hyphens-auto [overflow-wrap:anywhere] desk:text-[42px]">{name}</h1>
        {line && <p className="mt-1.5 text-mut desk:text-lg">{line}</p>}
        {paid && <p className="mt-1"><Sponsored /></p>}
        <div className="mt-5">{count}</div>
        {action}
      </div>
      <div className="mt-4 desk:mt-0">{map}{rows}{foot}</div>
    </div>
  );
}

/** A visual list: its cover with the name on it, large photos, and the count beside the button (Alex, 27 Dec 2026). */
function Visual({ top, cover, by, maker, photo, name, line, paid, map, bar, rows, foot }: { top: ReactNode; cover: string; by: string; maker: string | null; photo: string | null; name: string; line: string | null; paid: boolean; map: ReactNode; bar: ReactNode; rows: ReactNode; foot?: ReactNode }) {
  const who = <><Round name={by} username={maker ?? undefined} photo={photo} size={36} /><span className="min-w-0 leading-snug"><span className="block truncate text-[15px] font-semibold">{by}</span>{paid && <Sponsored photo className="block" />}</span></>;
  return (
    <div className="mx-auto max-w-[1040px] pb-28">
      <header className="relative -mx-4 -mt-4 flex min-h-[440px] flex-col justify-between overflow-hidden bg-[#120E26] p-4 text-white desk:mx-0 desk:mt-0 desk:min-h-[520px] desk:rounded-[32px] desk:p-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={listPhoto(cover)} alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
        <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(10,6,28,.5),rgba(10,6,28,0)_30%,rgba(10,6,28,.15)_50%,rgba(10,6,28,.86))]" />
        <div className="relative">{top}</div>
        <div className="relative">
          {maker ? <Link href={`/u/${maker}`} className="flex min-h-11 w-fit max-w-full items-center gap-2.5">{who}</Link> : <span className="flex min-h-11 items-center gap-2.5">{who}</span>}
          <h1 className="mt-2 text-balance font-display text-[42px] font-semibold leading-[1.02] tracking-[-0.03em] hyphens-auto [overflow-wrap:anywhere] desk:text-[68px]">{name}</h1>
          {line && <p className="mt-2 text-white/90 desk:text-lg">{line}</p>}
        </div>
      </header>
      <div className="mt-5 desk:mt-8">{map}{rows}{foot}</div>
      {bar}
    </div>
  );
}
/** The photo on top: the one its maker chose, else the first there is. */
const coverIn = (cover: string | null, rows: { id: string }[], photos: Record<string, string[]> | null) => cover ?? rows.flatMap((r) => photos?.[r.id]?.[0] ?? [])[0] ?? null;

/** For who has no account. `code`: they came in through a secret link. */
export function OpenView({ list, code = null, signedIn = false, preview = null }: { /** You made it and only look: where Back goes. */ preview?: string | null; list: OpenList; code?: string | null; /** They have an account and only join. */ signedIn?: boolean }) {
  const { rows, total } = list.page, cover = list.visual && !list.together ? coverIn(list.cover, rows, list.photos) : null, { points, count } = list.points, countries = list.category === "country";
  const map = countries ? listMap(rows.map((r) => ({ done: false, country: r.country })), { aspect: 1.6 }) : count >= 2 && count > total / 2 ? pointsMap(points, 1.6) : null;
  const forRows: RowList = { id: list.id, categoryKey: list.category, ranked: list.numbers && rows.some((r) => r.rank != null), wide: total > 99, byYear: false, few: null, same: null, photos: list.photos, open: true, guide: !!cover, word: list.word };
  const box = "aspect-[3/2] overflow-hidden rounded-map border border-edge bg-[var(--sea)]";
  const path = code ? `/s/${code}` : list.path, shut = rows.filter((r) => isClosed(r.closed, r.reopens)).map((r) => r.id), info = { shut, face: { categoryKey: list.category, look: { icon: list.icon, hue: list.hue } }, id: preview ? `preview-${list.id}` : list.id, name: list.name, path, code, total: total - shut.length, things: rows.map((r) => r.id), done: rows.filter((r) => r.done).map((r) => r.id), signedIn, word: countWord(list.category, list.word), track: trackWord(list.category, list.word), together: list.together };
  const shownMap = map && <MapBox>{code || preview ? <div className={box}><StillMap map={map} label={list.name} /></div> : <ListMap map={map} listId={list.id} part={null} done={0} shapes={countries} label={list.name} className="aspect-[3/2]" />}</MapBox>;
  const things = <ul className={rowsClass(!!cover)}>{rows.map((r, i) => <Row key={r.id} r={rowOf(r)} list={forRows} i={i} />)}</ul>;
  const foot = <div className="mt-6 flex justify-center gap-1 text-sm text-mut">{!signedIn && <Link href="/explore" className="inline-flex min-h-11 items-center px-3">Other lists</Link>}{signedIn && <span className="inline-flex min-h-11 items-center px-3">{list.by} sees who follows</span>}{!code && <ReportLink id={list.id} />}</div>;
  const who = { by: list.by, maker: list.maker?.username ?? null, photo: photoUrl(list.maker?.photo), name: list.name, line: list.description, paid: list.paid };
  if (cover) return (
    <OpenTicking list={info}>
      {!preview && !code && <CountOpen id={list.id} />}
      <Visual {...who} cover={cover} map={shownMap} rows={things} foot={preview ? null : foot}
        top={<div className="flex items-center justify-between gap-2">{preview ? <Link href={preview} className="inline-flex min-h-11 items-center rounded-full bg-black/45 px-4 text-[15px] font-semibold backdrop-blur">Back to editing</Link> : <Link href="/explore" className="font-display text-[21px] font-semibold lowercase tracking-[-0.03em]">{APP_NAME}</Link>}<span className="flex gap-2">{map && <MapPill dark />}{!preview && <ShareButton dark path={path} name={list.name} />}</span></div>}
        bar={<GlassBar tabs={signedIn} count={<OpenSmall list={info} />}>{preview ? null : <SaveBar list={info} look="small" />}</GlassBar>} />
    </OpenTicking>
  );
  return (
    <OpenTicking list={info}>
      {!preview && !code && <CountOpen id={list.id} />}
      <Frame {...who} asks={list.together}
        top={preview ? <Link href={preview} className="inline-flex min-h-11 items-center font-semibold text-acc">Back to editing</Link> : <div className="flex items-center justify-between gap-3"><Link href="/explore" className="font-display text-[21px] font-semibold lowercase tracking-[-0.03em]">{APP_NAME}</Link><ShareButton path={path} name={list.name} /></div>}
        count={<OpenCount list={info}>{map && <MapPill />}</OpenCount>}
        map={shownMap}
        action={preview ? null : list.together ? <><SaveBar list={info} look="join" /><p className="mt-3 text-center text-sm text-mut">You see what the others ticked here, and they see yours.</p></> : <SaveBar list={info} />}
        rows={things} foot={foot} />
    </OpenTicking>
  );
}

/** For who has an account and doesn't follow it yet: the same page with their own ticks, and Follow. */
export function OpenForMe({ list }: { list: Mine }) {
  const count = { done: list.allDone, total: list.allTotal }, maker = list.about.by.url?.replace(/^\/u\//, "") ?? null, usual = usualTotal(count, list.rule);
  const forRows: RowList = { id: list.id, categoryKey: list.categoryKey, ranked: list.ranked, wide: false, byYear: false, few: list.cut ? FEW : null, same: null, photos: list.photos, open: true, word: list.word };
  const cover = list.guide ? coverIn(list.cover, list.rows.map((r) => ({ id: r.entityId })), list.photos) : null;
  if (cover) forRows.guide = true;
  const who = { by: list.about.by.name, maker, photo: list.makerPhoto, name: list.name, line: list.description, paid: list.paid }, word = countWord(list.categoryKey, list.word);
  const menu = <ListMenu listId={list.id} name={list.name} category={list.categoryKey} share={{ path: list.path, name: list.name }} mark={list.mark} about={list.about} settings={null} adds={false} mine={false} onlyMe={false} left={false} guest={false} signedIn parts={false} part={null} partName={null} typeId={null} fact={null} copyable={list.copyable} />;
  const map = list.map && <MapBox><ListMap map={list.map} listId={list.id} part={null} done={list.done} shapes={list.categoryKey === "country"} label={list.name} className="aspect-[2/1]" /></MapBox>;
  const rows = <ul className={rowsClass(!!cover)}>{list.rows.map((r, i) => <Row key={r.entityId} r={r} list={forRows} i={i} />)}</ul>;
  const follow = <FollowButton wide key={list.id} listId={list.id} name={list.name} part={null} asks={false} tracks={null} followed={false} onHome total={{ now: showsTotal(count, list.rule), usual }} />;
  if (cover) return (
    <OpenTicking list={null}>
      <CountOpen id={list.id} />
      <Visual {...who} cover={cover} map={map} rows={rows}
        top={<div className="flex items-center justify-between gap-2 desk:justify-end"><BackButton /><span className="flex items-center gap-2">{list.map && <MapPill dark />}<span className="rounded-full bg-black/45 backdrop-blur [&_button]:text-white">{menu}</span></span></div>}
        bar={<GlassBar tabs count={<SmallCount done={count.done} total={count.total} word={word} />}><span className="shrink-0">{follow}</span></GlassBar>} />
    </OpenTicking>
  );
  return (
    <OpenTicking list={null}>
      <CountOpen id={list.id} />
      <Frame {...who} map={map} rows={rows}
        top={<div className="flex items-center justify-between gap-3 desk:justify-end"><BackButton />{menu}</div>}
        count={<CountLine done={count.done} total={count.total} word={word}>{list.map && <MapPill />}</CountLine>}
        action={<div className={`${BAR} ${OVER_TABS}`}>{follow}</div>} />
    </OpenTicking>
  );
}
