import Link from "next/link";
import { whyClosed } from "@/lib/closed-list";
import { Sponsored } from "@/components/sponsored";
import { EyeSlash, InstagramLogo, LockSimple, PencilSimple, UsersThree } from "@phosphor-icons/react/dist/ssr";
import { FEW, FEW_LEFT, FILTER_LABEL, SORT_LABEL, getKnown, getMergeOffer, getListFacts, type Pills, type getList } from "@/lib/data";
import { onInstagram } from "@/lib/list-mark";
import { PieceBadge } from "@/components/badge";
import { CategoryTile } from "@/components/icon";
import { Bar, Count } from "@/components/progress";
import { ClosedHead, FewLeft, LeftRows, FewSoon, FinishedCard, hueOf, NextList } from "@/components/list-finished";
import { SettleFinished } from "@/components/finished";
import { doneText, isShort, showsTotal, usualTotal } from "@/lib/total";
import { BackButton } from "@/components/back-button";
import { FollowButton } from "@/components/follow-button";
import { FollowPart, PartCard } from "@/components/part-card";
import { listHref, typeItems } from "@/lib/list-parts";
import { PartPills } from "@/components/part-pills";
import { ListSearch, SeeWhole, ShowAll, ShowMore, SortFilter, StayOnTop } from "@/components/list-controls";
import { AddButton } from "@/components/add-sheet";
import { BringHere } from "@/components/make/bring-card";
import { LogAnyway } from "@/components/log-anyway";
import { AfterTick, NoteOpened } from "@/components/after-tick";
import { NearYou } from "@/components/near-you";
import { sizeText } from "@/lib/explore";
import { addWord, countWord, headingOf, hueVars, listLook, plural } from "@/lib/categories";
import { Round } from "@/components/profile/round";
import { AddTo } from "@/components/make/add-panel";
import { SuggestTo, Waiting } from "@/components/make/suggest-to";
import { ListMenu } from "@/components/list-menu";
import { PullOnce } from "@/components/later";
import type { RowList } from "@/components/list-row";
import { Rows, type Stay } from "@/components/list-rows";
import { NearRows } from "@/components/near-rows";
import { ListThroughLine, ShareLine } from "@/components/through";
import { TogetherHead, TogetherHost, TogetherLine } from "@/components/together";
import { ListMap } from "@/components/list-map";
import { ListFacts } from "@/components/list-facts";
import { MergeLine } from "@/components/merge-line";
import { isPick, sameTopic } from "@/lib/import-goes";
import { KnownLine } from "@/components/known-now";
import { ListArrival } from "@/components/list-arrival";
import { OpenTicking, OursBar, OursCount, OursLine, SaveBar, type OpenInfo } from "@/components/open/open-ticking";
import { Suspense, type CSSProperties } from "react";
import { LastPage, Piece } from "@/components/last-page";

type List = NonNullable<Awaited<ReturnType<typeof getList>>>;

/** Comes in after the list, so the page never waits for it. One fact alone is too little to show. */
async function Facts({ list }: { list: List }) {
  const { own } = list;
  const { facts, pinned } = await getListFacts(list.id, own?.part?.id ?? null, list.categoryKey);
  // Of the lists inside this one only what you have there: "4 Booker Prize".
  const inside = own ? [] : ((await list.soon.pills) ?? list).inside.filter((l) => l.done > 0 && !isShort(l, l.rule));
  facts.push(...inside.map((l) => ({ key: `list:${l.id}`, value: l.done.toLocaleString("en"), label: l.name, short: l.name, note: null, thing: null, own: true, href: listHref(l.slug) })));
  return facts.length > 1 ? <ListFacts listId={list.id} facts={facts} pinned={pinned} canPin={list.followed && !own} title={own?.name ?? list.name} /> : null;
}

/** One line at most on your own list: that nearly all of it fits one of ours, else what we know of it by now. */
async function KnownNow({ id, name }: { id: string; name: string }) {
  const [known, offer] = await Promise.all([getKnown(id), isPick(name) ? null : getMergeOffer(id)]);
  if (offer && sameTopic(name, offer.type, [offer.name, plural(offer.type, 2), headingOf(offer.type)])) return <MergeLine listId={id} name={name} offer={offer} />;
  return known.length ? <KnownLine key={known.map((k) => k.id).join()} listId={id} known={known} /> : null;
}

/** With fewer of your own than this on a catalogue, a few close by stand below them. */
const FEW_OF_YOURS = 5;
/** On a computer the list stands at the left, on a little of its own colour, and its map fills the right side from top to bottom (Alex, 2 Jan 2027). */
const SPLIT = "desk:-mx-6 desk:-mb-10 desk:-mt-6 desk:min-h-[calc(100dvh-20px)] desk:rounded-l-[24px] desk:bg-[linear-gradient(180deg,color-mix(in_srgb,var(--wash)_62%,transparent),transparent_230px)] desk:bg-[length:min(46%,760px)_230px] desk:bg-no-repeat desk:overflow-clip desk:rounded-r-[24px]", LEFT = "desk:px-8 wide:px-10";
const MAP_BOX = "aspect-[2/1] desk:aspect-auto desk:h-dvh desk:rounded-none desk:border-0";

async function MapOf({ list, name }: { list: List; name: string }) {
  const map = list.map ?? await list.soon.map;
  return map && <ListMap map={map} listId={list.id} part={list.part?.id ?? null} fact={list.fact} done={list.done} shapes={list.categoryKey === "country"} way={list.way} saw={list.saw} label={name} className={MAP_BOX} />;
}
async function PillsOf({ list }: { list: List }) {
  const p: Pills = (await list.soon.pills) ?? list;
  return <PartPills listId={list.id} listName={list.name} followed={list.followed} whole={list.followsWhole} signedIn={list.signedIn}
    places={p.partChoices} facts={list.factParts} fact={list.fact} top={p.topTypes} topLists={p.topLists} inside={p.inside} onHome={p.onHome} />;
}

export function ListView({ list, ours = null }: { list: List; /** Its boxes tick on this device, because nobody is signed in. */ ours?: OpenInfo | null }) {
  const empty = list.failed ? "This list didn't load. Pull down or reload to try again."
    : list.q ? "Nothing on this list with that name"
    : list.filter === "logged" ? (list.yoursFirst ? "Nothing here yet. Search above for the first one" : "Nothing logged yet")
    : list.filter === "through" ? "Nothing here is ticked through another log"
    : list.filter === "later" ? "Nothing saved for later on this list"
    : list.filter === "notyet" ? "You have them all" : "This list is empty for now";
  const forRows: RowList = { id: list.id, slug: list.slug, categoryKey: list.categoryKey, ranked: list.ranked, wide: list.total > 99, byYear: list.sort === "newest" || list.sort === "oldest", few: list.cut ? Math.max(FEW, list.rows.findLastIndex((r) => r.done) + 1) : null, same: list.same, way: list.way, saw: list.saw, sport: list.sport, photos: list.photos, guide: list.guide, word: list.word, which: list.which.length ? list.which : undefined, pull: list.signedIn, later: list.signedIn && !ours, opens: list.signedIn && !ours && !list.guide };
  // A catalogue that shows what you logged: your list, that you add to.
  const mineOnly = list.yoursFirst && list.filter === "logged" && !list.q;
  if (mineOnly) forRows.own = true;
  if (list.past) forRows.past = true;
  // On a list you follow, adding goes before looking for something: that search finds what is ticked as well.
  const adds = mineOnly || (list.names > 0 && list.signedIn) || (list.signedIn && list.followed && !list.mine && !list.own && !list.part && !list.fact && list.long && !list.q);
  // Nothing found, and nothing can be added: then it says why, and offers the diary. A list of people says it in its own words.
  const closed = !list.takesMissing && list.about.by.kind !== "person" && !list.names, why = closed ? whyClosed(list.slug, list.categoryKey, list.name) : null;
  const mapped = !!list.map || !!list.soon.map, two = mapped;
  // A part as a list of its own: its name, its count, its Follow, and what list it comes from.
  const { own } = list, name = own?.name ?? list.name, whole = listHref(list.slug);
  const count = own ? { done: own.done, total: own.total } : { done: list.allDone, total: list.allTotal };
  // A short list shows how far you are in its badge, so it needs no line for that.
  const short = !ours && list.signedIn && isShort(count, list.rule) && (!list.mark || list.mark === "pinpoint");
  const fin = list.finished && !ours;
  if (fin && list.toGo <= 0 && !list.guide) forRows.glow = hueOf(list);
  // A tick never moves a row while the list is open; these orders would.
  const stay: Stay = { key: [list.id, list.sort, list.filter, list.q, own?.part?.id ?? list.part?.id, list.fact, list.near?.ask.from ?? list.from].join("|"), moves: ["logged", "stars", "visited"].includes(list.sort), start: !list.from };
  // How you follow a finished list is behind the three dots, so its card stands alone (Alex, 30 Dec 2026). Not where leaving asks first, or for a part.
  const inMenu = fin && !own && !list.mine && list.followsWhole && !list.canAdd && !list.guest && !list.left;
  // What is open is what Follow is about: a part that can be followed, else the list.
  const at = own ?? list.onScreen, part = at?.part?.can ? at : null, open = part ? { name: part.name, done: part.done, total: part.total } : { name: list.name, done: list.allDone, total: list.allTotal };
  // Nobody else sees what you did here: a small reminder beside how you follow it.
  const hidden = list.showsOthers && !ours ? list.hidden : null, eye = hidden && <span role="img" aria-label="Only you see this" title="Only you see this" className="grid size-9 place-items-center rounded-full bg-segb text-mut"><EyeSlash size={18} aria-hidden /></span>;
  const place = part ? listHref(list.slug, part.part) : list.path;
  const page = (
    <div data-split={two || undefined} style={two ? { "--wash": hueVars(listLook(list.categoryKey, list.look).hue).tint } as CSSProperties : undefined}
      className={two ? `${SPLIT} desk:grid desk:grid-cols-[minmax(400px,46%)_minmax(0,1fr)] desk:grid-rows-[auto_1fr] wider:grid-cols-[760px_minmax(0,1fr)]` : "on-list mx-auto max-w-3xl"}>
    <div className={two ? `desk:col-start-1 desk:row-start-1 desk:pt-[25px] ${LEFT}` : ""}>
      <Suspense><ListArrival /></Suspense>
      {list.signedIn && !ours && !list.failed && (
        <NoteOpened list={{ href: place, name: open.name, categoryKey: list.categoryKey, look: list.look, line: open.done ? doneText(open, list.rule, countWord(list.categoryKey, list.word)) : sizeText({ ...open, categoryKey: list.categoryKey, under: list.sport, word: list.word, catalogue: part ? part.large : list.catalogue }) ?? "", follow: list.followed || list.mine || list.left ? null : { list: list.id, part: part?.part?.id ?? null } }} />
      )}
      {fin && !list.settled && (own ? own.part?.on : list.followsWhole) && <SettleFinished ids={[own?.part ? `${list.id}:${own.part.id}` : list.id]} />}
      <div className="flex items-start gap-3">
        <BackButton />
        {fin ? null : short ? <span className="-m-1 flex shrink-0"><PieceBadge {...count} categoryKey={list.categoryKey} look={list.look} size={60} /></span>
          : <CategoryTile categoryKey={list.categoryKey} look={list.look} size={44} mark={list.mark} />}
        <div className="min-w-0 flex-1 pt-2.5 desk:pt-2">
          <h1 className={`font-display font-bold text-balance [overflow-wrap:anywhere] leading-[1.08] tracking-[-0.03em] text-[22px] desk:text-[32px]`}>{name}</h1>
          {own && <p className="mt-1 text-sm text-mut">Part of <Link href={whole} className="tap-tall relative font-medium text-acc">{list.name}</Link></p>}
          {!own && list.partOf && <p className="mt-1 text-sm text-mut">Part of <Link href={listHref(list.partOf.slug)} className="tap-tall relative font-medium text-acc">{list.partOf.name}</Link></p>}
          {list.concerts > 0 && <p className="mt-1 text-sm text-mut">{!list.yoursFirst && `${list.total.toLocaleString("en")} on it, `}{list.concerts.toLocaleString("en")} {list.concerts === 1 ? "concert" : "concerts"}</p>}
          {/* Somebody else made it. */}
          {!own && list.about.by.kind === "person" && !list.mine && !list.left && !list.guest && <p className="mt-1.5 flex min-w-0 items-center gap-2 text-sm text-mut"><Round name={list.about.by.name} username={list.about.by.url?.replace(/^\/u\//, "")} photo={list.makerPhoto} size={22} /><span className="truncate">by {list.about.by.url ? <Link href={list.about.by.url} className="tap-tall relative font-medium text-ink">{list.about.by.name}</Link> : list.about.by.name}</span></p>}
          {/* Whose list it follows, where somebody chose what is on it. "World Heritage" says it by itself. */}
          {!own && list.mark !== null && list.about.source?.org && <p className="mt-1 flex items-center gap-1 text-sm text-mut"><span className="truncate">Source: {list.about.source.org}</span>
            {onInstagram(list.about.source.url) && <InstagramLogo size={16} role="img" aria-label="on Instagram" className="shrink-0" />}</p>}
        </div>
        {(inMenu || list.mine) && eye && <span className="mt-1 flex min-h-11 items-center">{eye}</span>}
        <span className="mt-1"><ListMenu listId={list.id} name={list.name} category={list.categoryKey} share={{ path: own ? listHref(list.slug, own.part) : list.path, name, whole: !own }} mark={list.mark} about={list.about} settings={(list.mine || inMenu) && !own ? { yours: list.mine, followed: list.followsWhole || list.followed, total: { now: showsTotal(count, list.rule), usual: usualTotal(count, list.rule) }, tracks: list.tracks, hidden } : null} hides={!inMenu && !list.mine && !list.followsWhole && !(own && own.part?.on) && (count.done > 0 || !!hidden) ? hidden : null} adds={list.canAdd} mine={list.mine} onlyMe={list.onlyMe} left={list.left} guest={list.guest} signedIn={list.signedIn} parts={list.partsToFollow} part={list.part?.id ?? null} partName={list.part?.name ?? null} typeId={list.typeId} fact={list.fact} copyable={list.copyable} ticks={list.signedIn && !ours && !list.failed ? { some: count.done > 0, part: own ? own.part?.id ?? null : null, fact: own && !own.part ? list.fact : null } : null} /></span>
      </div>
      {list.mine && list.onlyMe && <p className="mt-3 flex items-center gap-1.5 text-sm text-mut">{list.forFriends ? <UsersThree size={15} aria-hidden /> : <LockSimple size={15} aria-hidden />}{list.takenDown ? "We took this list out of sight. Only you see it" : list.forFriends ? "Your friends see this list" : list.shared ? "Only you and people with the link" : "Only you see this list"}</p>}
      {list.guest && <p className="mt-3 flex items-center gap-1.5 text-sm text-mut"><LockSimple size={15} aria-hidden />{list.about.by.name} shared this with you</p>}
      {list.left && <p className="mt-3 text-sm text-mut">Its maker took this list back. You keep a copy.</p>}
      {!own && list.mine && <ShareLine key={list.id} listId={list.id} name={list.name} path={list.path} things={list.count.total > 0} show={list.showShare} />}
      {!own && list.mine && <Suspense><KnownNow id={list.id} name={list.name} /></Suspense>}
      {!own && list.mine && !list.onlyMe && list.followers > 0 && (
        <Link href={`/make/${list.id}/followers`} className="-mb-2 mt-1.5 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-acc"><UsersThree size={17} aria-hidden />{list.followers.toLocaleString("en")} {list.followers === 1 ? "follower" : "followers"}</Link>
      )}
      {fin && <FinishedCard list={list} />}
      {!inMenu && <div className="mt-3 flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {fin ? <span /> : ours ? <OursCount list={ours} rule={list.rule} categoryKey={list.categoryKey} word={list.word} /> : <Count {...count} rule={list.rule} categoryKey={list.categoryKey} word={list.word} />}
        {(list.mine || list.canAdd) && !own && !list.left && <span className="ml-auto flex shrink-0 gap-2">
          <AddTo list={{ id: list.id, name: list.name, category: list.categoryKey, on: list.rows.map((r) => r.entityId), empty: list.mine && !list.allTotal }} />
          <Link href={`/make/${list.id}`} className="tap-tall relative flex min-h-10 items-center gap-1.5 rounded-full border border-edge bg-pill px-4 text-sm font-semibold"><PencilSimple size={16} aria-hidden />Edit</Link>
        </span>}
        {list.guest && !list.canAdd && !own && <span className="ml-auto"><SuggestTo list={{ id: list.id, name: list.name, category: list.categoryKey, by: list.about.by.name, on: list.rows.map((r) => r.entityId), open: false }} /></span>}
        {ours ? <SaveBar list={ours} look="follow" /> : own ? <span className="ml-auto flex shrink-0 items-center gap-2">{!list.mine && eye}<FollowPart list={list} at={own} /></span> : !(list.mine && !list.left) && <span className="ml-auto flex shrink-0 items-center gap-2">{eye}<FollowButton key={list.id} listId={list.id} name={list.name} part={list.part?.id ?? list.typeId} asks={list.asksPart || !!list.tracks} tracks={list.tracks} followed={list.followsWhole} total={{ now: showsTotal(count, list.rule), usual: usualTotal(count, list.rule) }} leaves={(list.guest && !list.forFriends) || list.left} hidden={hidden} /></span>}
      </div>}
      {showsTotal(count, list.rule) && !short && !fin && <div className="mt-2">{ours ? <OursLine list={ours} /> : <Bar {...count} />}</div>}
      {list.soon.next && <Suspense fallback={<LastPage piece="next">{null}</LastPage>}><Piece name="next"><NextList list={list} /></Piece></Suspense>}
      <TogetherLine />
      {(list.followed || list.mine) && count.done > 1 && (
        <Suspense fallback={<LastPage piece="facts"><div aria-hidden className="mt-3 h-[60px] animate-pulse rounded-card bg-card/60" /></LastPage>}><Piece name="facts"><Facts key={own?.part?.id} list={list} /></Piece></Suspense>
      )}
      {list.paid && !own && <p className="mt-2.5"><Sponsored /></p>}
      {/* Only where somebody chose what is on it, on one line: "Cities" needs no words. The rest is under "About this list". */}
      {!own && list.description && (list.mark !== null || !list.about.line) && <p className={`mt-2.5 text-sm text-mut ${list.about.line ? "truncate" : ""}`}>{list.description}</p>}
    </div>
    {/* One map: under the title on a phone, the right column on a computer. */}
    {mapped && (
      <div className={`mt-2.5 ${two ? "desk:col-start-2 desk:row-span-2 desk:row-start-1 desk:mt-0" : ""}`}>
        <div className={two ? "desk:sticky desk:top-0" : ""}>
          {/* The rows never wait for the map: it comes in where it will stand. */}
          <Suspense fallback={<LastPage piece="map"><div aria-hidden className={`rounded-map border border-edge bg-[var(--sea)] ${MAP_BOX}`} /></LastPage>}><Piece name="map"><MapOf list={list} name={name} /></Piece></Suspense>
        </div>
      </div>
    )}
    <div className={two ? `desk:col-start-1 desk:row-start-2 desk:pb-10 ${LEFT}` : ""}>
      {list.soon.few && !ours && <Suspense fallback={<LastPage piece="few"><FewSoon n={Math.min(list.toGo, FEW_LEFT)} /></LastPage>}><Piece name="few"><FewLeft list={list} rows={forRows} all={own ? `${listHref(list.slug, own.part)}?filter=notyet` : `${whole}?filter=notyet`} /></Piece></Suspense>}
      <ListThroughLine key={list.id} listId={list.id} count={list.through} show={list.explainThrough && list.through > 0} />
      {!own && list.hasPills && (
        <Suspense fallback={<LastPage piece="pills"><div aria-hidden className="mt-3 h-10" /></LastPage>}><Piece name="pills"><PillsOf list={list} /></Piece></Suspense>
      )}
      {!own && list.onScreen && <PartCard list={list} at={list.onScreen} href={listHref(list.slug, list.onScreen.part)} />}
      {list.total > 1 && (
        <StayOnTop back>
          {adds ? <AddButton names={list.names} list={forRows} word={addWord(list.categoryKey, list.sport ?? (list.races ? "any" : null), list.slug)} name={list.name} total={list.total} types={typeItems(list.factParts).sort((a, b) => b.members - a.members)} closed={closed ? { why } : null} />
            : (list.long || list.q) && <ListSearch q={list.q} total={list.catalogue ? 0 : list.total} />}
          <SortFilter locate={!!list.near && !list.near.city} row={list.long || !!list.q || adds} only={mineOnly}
            sorts={list.sorts.map((k) => ({ key: k, label: k === "rank" && list.unchecked ? "Best known first" : k === "rank" && list.ownOrder ? (list.mine ? "Your own order" : "The maker’s order") : k === "visited" ? `Date ${countWord(list.categoryKey, list.word)}` : SORT_LABEL[k] }))} sort={list.sort}
            filters={(Object.keys(FILTER_LABEL) as (keyof typeof FILTER_LABEL)[]).map((k) => ({ key: k, label: FILTER_LABEL[k] }))}
            filter={list.filter} usual={list.yoursFirst ? "logged" : "all"}
          />
        </StayOnTop>
      )}

      {list.yoursFirst && list.signedIn && !ours && !own && !closed && !list.failed && !list.allDone && !list.q && !list.part && !list.fact && !list.way && list.categoryKey && <BringHere id={list.id} kind={list.categoryKey} />}
      {!own && list.ideas.length > 0 && <Waiting key={list.ideas.map((i) => i.id).join()} items={list.ideas} by={list.about.by.name} />}
      <TogetherHead />
      <div className="loose mt-1.5 desk:-mx-4">
        {forRows.later && !forRows.own && !list.guide && list.rows.length > 0 && <PullOnce />}
        {list.rows.length && list.near ? (
          <NearRows key={list.id} rows={list.rows} list={forRows} ask={list.near.ask} stay={stay} />
        ) : list.rows.length ? (
          <Rows rows={list.rows} list={forRows} stay={stay} closed={<ClosedHead />} />
        ) : (
          <p className="rounded-card border border-edge bg-card px-4 py-6 text-center text-sm text-mut">{empty}{list.q && why && <span className="mt-1 block">{why}</span>}</p>
        )}
        {!list.rows.length && list.q && !list.failed && closed && list.signedIn && !ours && <div className="mt-3"><LogAnyway name={list.q} /></div>}
        {!list.rows.length && list.q && list.takesMissing && list.signedIn && !adds && <div className="mt-3 flex"><AddButton centre typed={list.q} names={list.names} list={forRows} word={addWord(list.categoryKey, list.sport ?? (list.races ? "any" : null), list.slug)} name={list.name} total={list.total} types={[]} /></div>}
        {list.yoursFirst && list.filter === "logged" && !list.q && !list.cut && list.more == null && list.total > list.matched && !list.names && <SeeWhole />}
        {mineOnly && list.matched > 0 && list.matched < FEW_OF_YOURS && list.sorts.includes("near") && <NearYou list={forRows} done={list.allDone} />}
        {list.cut && <ShowAll count={list.catalogue && !list.q ? null : list.matched} />}
        {list.more != null && <ShowMore from={list.more} />}
        {list.leaves && <Suspense fallback={<LastPage piece="left">{null}</LastPage>}><Piece name="left"><LeftRows list={list} rows={forRows} /></Piece></Suspense>}
        {list.signedIn && !ours && !list.failed && <AfterTick key={place} offers={list.offersFollow} stays={list.staysWhole} list={{ ...open, id: list.id, part: part?.part?.id ?? null, rule: list.rule, categoryKey: list.categoryKey, word: list.word, way: list.way }} />}
      </div>
    </div>
    </div>
  );
  return ours ? <OpenTicking list={ours}>{page}<div aria-hidden className="h-16" /><OursBar list={ours} /></OpenTicking> : <TogetherHost list={{ id: list.id, done: count.done, total: count.total }} all={list.together}>{page}</TogetherHost>;
}
