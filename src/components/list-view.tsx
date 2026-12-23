import Link from "next/link";
import { InstagramLogo, LockSimple, Plus, UsersThree } from "@phosphor-icons/react/dist/ssr";
import { FEW, FILTER_LABEL, SORT_LABEL, getListFacts, type getList, type ListRow } from "@/lib/data";
import { onInstagram } from "@/lib/list-mark";
import { CategoryTile } from "@/components/icon";
import { PartLine } from "@/components/list-name";
import { Bar, Count } from "@/components/progress";
import { FollowButton } from "@/components/follow-button";
import { FactChips, ListSearch, PartChips, ShowAll, ShowMore, SortFilter, StayOnTop } from "@/components/list-controls";
import { ListMenu } from "@/components/list-menu";
import { Tick } from "@/components/tick";
import { ListThroughLine, ShareLine } from "@/components/through";
import { ListMap } from "@/components/list-map";
import { Flag } from "@/components/flag";
import { ListFacts } from "@/components/list-facts";
import { ListArrival } from "@/components/list-arrival";
import { Suspense } from "react";

type List = NonNullable<Awaited<ReturnType<typeof getList>>>;

function Row({ r, list, i }: { r: ListRow; list: List; i: number }) {
  const byYear = list.sort === "newest" || list.sort === "oldest";
  const isCountry = list.categoryKey === "country";
  // Below the name: where it is (city, else country), plus the year you logged it; things without a place show their own year when sorted by it.
  const where = isCountry ? null : r.place;
  const place = [where ?? (byYear && r.year ? String(r.year) : null), r.logged && r.loggedYear ? String(r.loggedYear) : null]
    .filter(Boolean).join(", ");
  const sub = [r.closed, place].filter(Boolean).join(" · ") || null;
  // A cut list sends 16 names; the phone shows the first 8.
  const phoneHidden = list.cut && i >= FEW;
  return (
    <li data-id={r.entityId} className={`${phoneHidden ? "hidden desk:flex" : "flex"} min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0`}>
      {list.ranked && r.rank != null && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{r.rank}</span>}
      {r.country && list.categoryKey !== "continent" && <Flag code={r.country} size={isCountry ? 30 : 20} strong={isCountry} />}
      <Link href={`/e/${r.entityId}/${r.slug}`} className="min-w-0 flex-1 py-3">
        <span className="line-clamp-2 text-base font-medium">{r.name}</span>
        {sub && <span className="mt-0.5 block truncate text-sm text-mut">{sub}</span>}
        {r.note && <span className="mt-0.5 block text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>}
      </Link>
      <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} rating={r.rating} listId={list.id} via={r.via} />
    </li>
  );
}

/** The parts by a fact. Most facts are not known for everything, so a chosen one says for how many it is. */
function FactsOfThings({ list, parts }: { list: List; parts: NonNullable<List["factParts"]> }) {
  const chosen = parts.facts.find((f) => list.fact?.startsWith(`${f.key}:`));
  return (
    <div className="mt-2">
      <FactChips facts={parts.facts} chosen={list.fact} slug={list.slug} />
      {chosen && chosen.known < parts.total && (
        <p className="mt-1 text-sm text-mut">Known for {chosen.known.toLocaleString("en")} of {parts.total.toLocaleString("en")}. Know one that is missing? Suggest it on its page.</p>
      )}
    </div>
  );
}

/** Comes in after the list, so the page never waits for it. One fact alone is too little to show. */
async function Facts({ list }: { list: List }) {
  const { facts, pinned } = await getListFacts(list.id, list.part?.id ?? null, list.categoryKey);
  // A pinned fact is always about the whole list, so a part has no pins.
  return facts.length > 1 ? <ListFacts listId={list.id} facts={facts} pinned={pinned} canPin={list.followed && !list.part} title={`Your ${list.name}${list.part ? `, ${list.part.name}` : ""}`} /> : null;
}

export function ListView({ list, compact }: { list: List; compact?: boolean }) {
  const empty = list.failed ? "This list didn't load. Pull down or reload to try again."
    : list.q ? "Nothing on this list with that name"
    : list.filter === "logged" ? "Nothing logged yet"
    : list.filter === "through" ? "Nothing here is ticked through another log"
    : list.filter === "later" ? "Tap the heart on a page to keep it for later"
    : list.filter === "notyet" ? "You have them all" : "This list is empty for now";
  const two = !compact && !!list.map;
  return (
    <div className={two ? "desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(320px,44%)] desk:gap-x-8" : ""}>
    <div className={two ? "desk:col-start-1 desk:row-start-1" : ""}>
      {!compact && <Suspense><ListArrival name={list.name} /></Suspense>}
      <div className="flex items-start gap-3">
        <CategoryTile categoryKey={list.categoryKey} look={list.look} size={compact ? 36 : 44} mark={list.mark} />
        <div className={`min-w-0 flex-1 ${compact ? "pt-1.5" : "pt-2"}`}>
          <h1 className={`font-display font-semibold text-balance [overflow-wrap:anywhere] leading-[1.08] tracking-[-0.03em] ${compact ? "text-2xl" : "text-[25px] desk:text-[32px]"}`}>{list.name}</h1>
          {list.part && <PartLine part={list.part} className="mt-1.5" />}
          {list.about.source?.org && <p className="mt-1.5 text-sm text-mut">Source: {list.about.source.org}
            {onInstagram(list.about.source.url) && <InstagramLogo size={16} role="img" aria-label="on Instagram" className="ml-1 inline align-[-3px]" />}</p>}
        </div>
        <span className="mt-1"><ListMenu listId={list.id} name={list.name} slug={list.slug} mark={list.mark} about={list.about} mine={list.mine} onlyMe={list.onlyMe} left={list.left} guest={list.guest} signedIn={list.signedIn} parts={list.partsToFollow} part={list.part?.id ?? null} partName={list.part?.name ?? null} fact={list.fact} copyable={list.copyable} /></span>
      </div>
      {list.mine && list.onlyMe && <p className="mt-3 flex items-center gap-1.5 text-sm text-mut"><LockSimple size={15} aria-hidden />{list.takenDown ? "We took this list out of sight. Only you see it" : list.shared ? "Only you and people with the link" : "Only you see this list"}</p>}
      {list.guest && <p className="mt-3 flex items-center gap-1.5 text-sm text-mut"><LockSimple size={15} aria-hidden />{list.about.by.name} shared this with you</p>}
      {list.canAdd && <Link href={`/make/${list.id}`} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-tint px-4 text-sm font-semibold text-tk"><Plus size={16} weight="bold" aria-hidden />Add things</Link>}
      {list.left && <p className="mt-3 text-sm text-mut">Its maker took this list back. It stays here for you as it was.</p>}
      {!compact && list.mine && <ShareLine key={list.id} listId={list.id} name={list.name} slug={list.slug} show={list.showShare} />}
      {list.mine && !list.onlyMe && list.followers > 0 && (
        <Link href={`/make/${list.id}/followers`} className="-mb-2 mt-1.5 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-acc"><UsersThree size={17} aria-hidden />{list.followers.toLocaleString("en")} {list.followers === 1 ? "follower" : "followers"}</Link>
      )}
      <div className="mt-4 flex min-h-9 items-center justify-between gap-3">
        <Count done={list.done} total={list.total} categoryKey={list.categoryKey} />
        {list.signedIn && <FollowButton key={list.id} listId={list.id} name={list.name} part={list.part?.id ?? null} asks={list.partsToFollow} followed={list.followed} onHome={list.listOnHome} leaves={list.guest || list.left} />}
      </div>
      <div className="mt-2"><Bar done={list.done} total={list.total} /></div>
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
      {list.levels.length > 0 && (
        <div className="mt-4"><PartChips listId={list.id} listName={list.name} followed={list.followed} whole={list.followsWhole} signedIn={list.signedIn} slug={list.slug} levels={list.levels} trail={list.trail} part={list.part?.id ?? null} onHome={list.onHome} /></div>
      )}
      {list.factParts && list.factParts.facts.length > 0 && <FactsOfThings list={list} parts={list.factParts} />}
      {list.total > 1 && (
        <StayOnTop>
          {(list.long || list.q) && <ListSearch q={list.q} />}
          <SortFilter row={list.long || !!list.q}
            sorts={list.sorts.map((k) => ({ key: k, label: k === "rank" && list.unchecked ? "Best known first" : SORT_LABEL[k] }))} sort={list.sort}
            filters={(Object.keys(FILTER_LABEL) as (keyof typeof FILTER_LABEL)[]).map((k) => ({ key: k, label: FILTER_LABEL[k] }))}
            filter={list.filter}
          />
        </StayOnTop>
      )}

      <div className="mt-2">
        {list.rows.length ? (
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {list.rows.map((r, i) => <Row key={r.entityId} r={r} list={list} i={i} />)}
          </ul>
        ) : (
          <p className="rounded-card border border-cl bg-card px-4 py-6 text-center text-sm text-mut">{empty}</p>
        )}
        {list.cut && <ShowAll count={list.matched} />}
        {list.more != null && <ShowMore from={list.more} />}
      </div>
    </div>
    </div>
  );
}
