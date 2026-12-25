import Link from "next/link";
import { InstagramLogo, LockSimple, Plus, UsersThree } from "@phosphor-icons/react/dist/ssr";
import { FEW, FILTER_LABEL, SORT_LABEL, getKnown, getListFacts, type getList } from "@/lib/data";
import { onInstagram } from "@/lib/list-mark";
import { CategoryTile } from "@/components/icon";
import { PartLine } from "@/components/list-name";
import { Bar, Count } from "@/components/progress";
import { showsTotal, usualTotal } from "@/lib/total";
import { BackButton } from "@/components/back-button";
import { FollowButton } from "@/components/follow-button";
import { PartPills } from "@/components/part-pills";
import { ListSearch, SeeWhole, ShowAll, ShowMore, SortFilter, StayOnTop } from "@/components/list-controls";
import { ListMenu } from "@/components/list-menu";
import { Row, type RowList } from "@/components/list-row";
import { NearRows } from "@/components/near-rows";
import { ListThroughLine, ShareLine } from "@/components/through";
import { ListMap } from "@/components/list-map";
import { ListFacts } from "@/components/list-facts";
import { KnownLine } from "@/components/known-now";
import { ListArrival } from "@/components/list-arrival";
import { Suspense } from "react";

type List = NonNullable<Awaited<ReturnType<typeof getList>>>;

/** Comes in after the list, so the page never waits for it. One fact alone is too little to show. */
async function Facts({ list }: { list: List }) {
  const { facts, pinned } = await getListFacts(list.id, list.part?.id ?? null, list.categoryKey);
  // A pinned fact is always about the whole list, so a part has no pins.
  return facts.length > 1 ? <ListFacts listId={list.id} facts={facts} pinned={pinned} canPin={list.followed && !list.part} title={`${list.name}${list.part ? `, ${list.part.name}` : ""}`} /> : null;
}

async function KnownNow({ id }: { id: string }) {
  const known = await getKnown(id);
  return known.length ? <KnownLine key={known.map((k) => k.id).join()} listId={id} known={known} /> : null;
}

export function ListView({ list, compact }: { list: List; compact?: boolean }) {
  const empty = list.failed ? "This list didn't load. Pull down or reload to try again."
    : list.q ? "Nothing on this list with that name"
    : list.filter === "logged" ? (list.yoursFirst ? "Nothing here yet. Search above for the first one" : "Nothing logged yet")
    : list.filter === "through" ? "Nothing here is ticked through another log"
    : list.filter === "later" ? "Tap the heart on a page to keep it for later"
    : list.filter === "notyet" ? "You have them all" : "This list is empty for now";
  const forRows: RowList = { id: list.id, categoryKey: list.categoryKey, ranked: list.ranked, wide: list.total > 99, byYear: list.sort === "newest" || list.sort === "oldest", few: list.cut ? FEW : null, same: list.same };
  const two = !compact && !!list.map;
  return (
    <div className={two ? "desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(320px,44%)] desk:gap-x-8" : ""}>
    <div className={two ? "desk:col-start-1 desk:row-start-1" : ""}>
      {!compact && <Suspense><ListArrival name={list.name} /></Suspense>}
      <div className="flex items-start gap-3">
        {!compact && <BackButton />}
        <CategoryTile categoryKey={list.categoryKey} look={list.look} size={compact ? 36 : 44} mark={list.mark} />
        <div className={`min-w-0 flex-1 ${compact ? "pt-1.5" : "pt-2"}`}>
          <h1 className={`font-display font-semibold text-balance [overflow-wrap:anywhere] leading-[1.08] tracking-[-0.03em] ${compact ? "text-2xl" : "text-[25px] desk:text-[32px]"}`}>{list.name}</h1>
          {list.concerts > 0 && <p className="mt-1 text-sm text-mut">{!list.yoursFirst && `${list.total.toLocaleString("en")} on it, `}{list.concerts.toLocaleString("en")} {list.concerts === 1 ? "concert" : "concerts"}</p>}
          {list.typeName && <PartLine part={{ id: "", name: list.typeName, code: null }} className="mt-1.5" />}
          {list.part && <PartLine part={list.part} className={list.typeName ? "mt-0.5" : "mt-1.5"} />}
          {list.about.source?.org && <p className="mt-1.5 text-sm text-mut">Source: {list.about.source.org}
            {onInstagram(list.about.source.url) && <InstagramLogo size={16} role="img" aria-label="on Instagram" className="ml-1 inline align-[-3px]" />}</p>}
        </div>
        <span className="mt-1"><ListMenu listId={list.id} name={list.name} slug={list.slug} mark={list.mark} about={list.about} mine={list.mine} onlyMe={list.onlyMe} left={list.left} guest={list.guest} signedIn={list.signedIn} parts={list.partsToFollow} part={list.part?.id ?? null} partName={list.part?.name ?? null} typeId={list.typeId} fact={list.fact} copyable={list.copyable} /></span>
      </div>
      {list.mine && list.onlyMe && <p className="mt-3 flex items-center gap-1.5 text-sm text-mut"><LockSimple size={15} aria-hidden />{list.takenDown ? "We took this list out of sight. Only you see it" : list.shared ? "Only you and people with the link" : "Only you see this list"}</p>}
      {list.guest && <p className="mt-3 flex items-center gap-1.5 text-sm text-mut"><LockSimple size={15} aria-hidden />{list.about.by.name} shared this with you</p>}
      {list.canAdd && <Link href={`/make/${list.id}`} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-tint px-4 text-sm font-semibold text-tk"><Plus size={16} weight="bold" aria-hidden />Add things</Link>}
      {list.left && <p className="mt-3 text-sm text-mut">Its maker took this list back. It stays here for you as it was.</p>}
      {!compact && list.mine && <ShareLine key={list.id} listId={list.id} name={list.name} slug={list.slug} show={list.showShare} />}
      {!compact && list.mine && <Suspense><KnownNow id={list.id} /></Suspense>}
      {list.mine && !list.onlyMe && list.followers > 0 && (
        <Link href={`/make/${list.id}/followers`} className="-mb-2 mt-1.5 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-acc"><UsersThree size={17} aria-hidden />{list.followers.toLocaleString("en")} {list.followers === 1 ? "follower" : "followers"}</Link>
      )}
      <div className="mt-4 flex min-h-9 items-center justify-between gap-3">
        <Count done={list.done} total={list.total} rule={list.rule} categoryKey={list.categoryKey} />
        {list.signedIn && <FollowButton key={list.id} listId={list.id} name={list.name} part={list.part?.id ?? null} onScreen={list.onScreen} asks={list.asksPart} followed={list.followed} whole={list.followsWhole} onHome={list.listOnHome} total={showsTotal(list, list.rule)} usual={usualTotal(list, list.rule)} leaves={list.guest || list.left} />}
      </div>
      {showsTotal(list, list.rule) && <div className="mt-2"><Bar done={list.done} total={list.total} /></div>}
      {!compact && !list.fact && (list.followed || list.mine) && list.done > 1 && (
        <Suspense key={list.part?.id ?? ""} fallback={<div aria-hidden className="mt-3 h-[76px] animate-pulse rounded-card bg-card/60" />}><Facts list={list} /></Suspense>
      )}
      {list.description && <p className="mt-3 text-sm text-mut">{list.description}</p>}
      {list.unchecked && <p className={`${list.description ? "mt-1" : "mt-3"} text-sm text-mut`}>Made by computer, not checked yet. See something wrong? Suggest an edit.</p>}
    </div>
    {/* One map: under the title on a phone, the right column on a computer. */}
    {list.map && (
      <div className={`mt-4 ${two ? "desk:col-start-2 desk:row-span-2 desk:row-start-1 desk:mt-0" : ""}`}>
        <div className={two ? "desk:sticky desk:top-24" : ""}>
          <ListMap map={list.map} listId={list.id} part={list.part?.id ?? null} fact={list.fact} done={list.done} shapes={list.categoryKey === "country"} label={list.name} className={compact ? "aspect-[16/10]" : "aspect-[3/2] desk:aspect-[1.1/1]"} />
        </div>
      </div>
    )}
    <div className={two ? "desk:col-start-1 desk:row-start-2" : ""}>
      <ListThroughLine key={list.id} listId={list.id} count={list.through} show={list.explainThrough && list.through > 0} />
      {(list.partChoices || !!list.factParts?.facts.length) && (
        <PartPills listId={list.id} listName={list.name} slug={list.slug} followed={list.followed} whole={list.followsWhole} signedIn={list.signedIn}
          places={list.partChoices} facts={list.factParts} fact={list.fact} top={list.topTypes} onHome={list.onHome} />
      )}
      {list.total > 1 && (
        <StayOnTop back={!compact}>
          {(list.long || list.q) && <ListSearch q={list.q} total={list.total} />}
          <SortFilter row={list.long || !!list.q}
            sorts={list.sorts.map((k) => ({ key: k, label: k === "rank" && list.unchecked ? "Best known first" : SORT_LABEL[k] }))} sort={list.sort}
            filters={(Object.keys(FILTER_LABEL) as (keyof typeof FILTER_LABEL)[]).map((k) => ({ key: k, label: FILTER_LABEL[k] }))}
            filter={list.filter} usual={list.yoursFirst ? "logged" : "all"}
          />
        </StayOnTop>
      )}

      <div className="mt-2">
        {list.rows.length && list.near ? (
          <NearRows key={list.id} rows={list.rows} list={forRows} ask={list.near.ask} city={list.near.city} />
        ) : list.rows.length ? (
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {list.rows.map((r, i) => <Row key={r.entityId} r={r} list={forRows} i={i} />)}
          </ul>
        ) : (
          <p className="rounded-card border border-cl bg-card px-4 py-6 text-center text-sm text-mut">{empty}</p>
        )}
        {list.yoursFirst && list.filter === "logged" && !list.q && !list.cut && list.more == null && list.total > list.matched && <SeeWhole count={list.total} />}
        {list.cut && <ShowAll count={list.matched} />}
        {list.more != null && <ShowMore from={list.more} />}
      </div>
    </div>
    </div>
  );
}
