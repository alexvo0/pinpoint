import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CaretRight, Heart, Plus } from "@phosphor-icons/react/dist/ssr";
import { BackButton } from "@/components/back-button";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { StillMap } from "@/components/list-map";
import { AboutTap } from "@/components/profile/about-tap";
import { ArrangeProfile, NotWhileArranging, ProfileButtons } from "@/components/profile/arrange";
import { BadgeOffer } from "@/components/profile/badge-offer";
import { DiaryDays } from "@/components/profile/diary-days";
import { CommonFriends } from "@/components/profile/common-friends";
import { FriendButton } from "@/components/profile/friend-button";
import { ListRows } from "@/components/profile/list-rows";
import { LookBar } from "@/components/profile/look";
import { PhotoPicker } from "@/components/profile/photo-picker";
import { PinPicker, type Ready } from "@/components/profile/pin-picker";
import { Badge, PinRow } from "@/components/profile/pins";
import { Round, type Person } from "@/components/profile/round";
import { ShareProfile, ShareTheirs } from "@/components/profile/share-profile";
import { MakerProfile } from "@/components/profile/maker-page";
import { getMyProfile, getUser } from "@/lib/data";
import { photoUrl } from "@/lib/images";
import { diaryDays } from "@/lib/diary-days";
import { listMap } from "@/lib/geo";
import { getMyPlace } from "@/lib/nearby";
import { getListsToLook, getMakerPage } from "@/lib/own-lists-data";
import { badgeToOffer, getDiaryTop, getFriendsGet, getLaterTop, getPinnedFacts, getProfile, getShownProfile, getStatIdeas, listsToFollow, MAX_PINS, type Profile, type ProfileList } from "@/lib/profile";
import { pinned, readyPins, type Been, type Part, type Pinned } from "@/lib/profile-layout";
import { APP_NAME, SITE_URL } from "@/lib/site";
import { todayHere } from "@/lib/today";
import { KeptPage, LastPage } from "@/components/last-page";
import { LoadingRows } from "@/components/loading";

/** From so many things on, a ready choice of pins is offered, once. */
const SOME = 10;

export async function generateMetadata({ params }: PageProps<"/u/[username]">): Promise<Metadata> {
  const { username } = await params, p = await getProfile(username);
  // People share their profile themselves; search engines stay out. A chat shows a picture with what everybody may see.
  if (!p) return { title: "Profile", robots: { index: false } };
  const title = `${p.name} on ${APP_NAME}`, description = p.bio || `${num(p.things)} ${p.things === 1 ? "thing" : "things"} on ${num(p.listCount)} ${p.listCount === 1 ? "list" : "lists"}`;
  const images = [{ url: new URL(`/u/${p.username}/card`, SITE_URL).toString(), width: 1200, height: 630, alt: p.name }];
  return { title: p.name, description, robots: { index: false }, openGraph: { title, description, siteName: APP_NAME, type: "profile", images }, twitter: { card: "summary_large_image", title, description, images } };
}

export default function ProfilePage({ params, searchParams }: PageProps<"/u/[username]">) {
  return (
    <main>
      <div className="px-4 pt-5 desk:px-0 desk:pt-0">
        <Suspense fallback={<LastPage><div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" /></LastPage>}>
          <Soon params={params}><KeptPage><ProfileContent params={params} searchParams={searchParams} /></KeptPage></Soon>
        </Suspense>
      </div>
    </main>
  );
}

/** Whose page it is, for your own: known as soon as your name is, long before your lists are counted. */
async function mineOf(params: PageProps<"/u/[username]">["params"]) {
  const [{ username }, me] = await Promise.all([params, getMyProfile()]);
  return me && me.username.toLowerCase() === username.toLowerCase() ? me : null;
}
async function Soon({ params, children }: { params: PageProps<"/u/[username]">["params"]; children: ReactNode }) {
  const me = await mineOf(params);
  if (!me) return children;
  // All of it at once, instead of the second half after the first.
  void getProfile(me.username); void getPinnedFacts(me.username); void getListsToLook(); void getLaterTop();
  const name = me.display_name || me.username;
  return (
    <Suspense fallback={(
      <LastPage>
        <div className="desk:rounded-t-[24px] desk:bg-[image:var(--band)] desk:py-7"><div className={`flex flex-col items-center text-center desk:flex-row desk:gap-7 desk:text-left ${IN}`}>
          <span className="flex rounded-full ring-4 ring-card outline outline-1 outline-offset-4 outline-cl"><Round name={name} username={me.username} photo={photoUrl(me.avatar_url)} mine /></span>
          <div><p className="mt-3.5 font-display text-[30px] font-bold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere] desk:mt-0 desk:text-[38px]">{name}</p>
          {me.bio && <p className="mx-auto mt-2 max-w-md text-[15px] text-mut [overflow-wrap:anywhere] desk:mx-0">{me.bio}</p>}</div>
        </div></div>
        <div className={IN}><LoadingRows rows={5} className="mt-16" /></div>
      </LastPage>
    )}>{children}</Suspense>
  );
}

const H2 = "heading";
const num = (n: number) => n.toLocaleString("en");

async function ProfileContent({ params, searchParams }: PageProps<"/u/[username]">) {
  const { username } = await params;
  // Asked for now, so they are on their way while the profile itself is counted. Your own has them already (Soon).
  if (!await mineOf(params)) { void getPinnedFacts(username); void getMakerPage(username); }
  const [p, sp] = await Promise.all([getProfile(username), searchParams]);
  if (!p) notFound();
  // An older username of theirs.
  if (p.username.toLowerCase() !== username.toLowerCase()) redirect(`/u/${p.username}`);
  // Your own page as others see it. `1` is how Settings asks for it.
  const look = p.mine && (sp.look === "friends" ? "friends" : sp.look === "everyone" || sp.look === "1" ? "everyone" : null);
  if (look) return <LookBar path={`/u/${p.username}`} as={look}><AsOthers username={p.username} as={look} /></LookBar>;
  return p.mine ? <Mine p={p} /> : <Theirs p={p} />;
}

async function AsOthers({ username, as }: { username: string; as: "everyone" | "friends" }) {
  const p = await getShownProfile(username, as === "friends" ? "friends" : "public");
  return p ? <Theirs p={p} mine /> : <p className="mt-10 text-center text-mut desk:pt-10">Only your friends can open your profile.</p>;
}

/** What stands on the sheet of a computer: never wider than reads well. */
const IN = "desk:mx-auto desk:w-full desk:max-w-[1320px] desk:px-8 wide:px-10";

/** Your name, and everything below it: on a phone in the order somebody chose. On a computer a soft band with the name, the pins in one row, and the diary in a card beside the rest (Alex, 2 Jan 2027). */
function Columns({ top, below, parts, order }: { top: ReactNode; /** Right below the name. */ below?: ReactNode; parts: Partial<Record<Part, ReactNode>>; order: Part[] }) {
  // For later stands in the left column of a computer.
  const shown = order.filter((p) => parts[p]), rest = shown.filter((p) => p !== "pins" && p !== "later"), two = rest.includes("diary") && rest.length > 1;
  const place = (p: Part) => (p === "pins" ? `desk:order-first desk:col-span-full ${rest.length ? "desk:border-b desk:border-line desk:pb-6" : ""}` : p === "later" ? "desk:hidden" : !two ? "" : p === "diary" ? "desk:col-start-2 desk:row-start-2 desk:row-span-3" : "desk:col-start-1");
  return (
    <>
      <div className="desk:rounded-t-[24px] desk:bg-[image:var(--band)] desk:py-7"><div className={IN}>{top}</div></div>
      <div className={IN}>
        {below}
        {shown.length > 0 && (
          <div className={`mt-6 flex flex-col gap-6 desk:gap-x-9 desk:gap-y-7 wide:gap-x-11 ${two ? "desk:grid desk:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] desk:grid-rows-[auto_auto_auto_1fr] desk:items-start" : ""}`}>
            {shown.map((p) => <div key={p} className={`min-w-0 ${place(p)}`}>{parts[p]}</div>)}
          </div>
        )}
      </div>
    </>
  );
}

const PinsPart = ({ pins, line, who, end }: { pins: Pinned[]; line: boolean; who: Person; end?: ReactNode }) => (
  <section aria-labelledby="pinned">
    <div className="desk:flex desk:flex-row-reverse desk:items-start desk:gap-4">
      <div className="mb-2.5 flex items-center justify-between px-1 desk:mb-0 desk:px-0"><h2 id="pinned" className={`${H2} desk:sr-only`}>Pinned</h2>{end}</div>
      <div className="min-w-0 desk:flex-1"><PinRow pins={pins} line={line} who={who} /></div>
    </div>
  </section>
);

/** The countries somebody has been to, as an extra on their profile. */
function MapPart({ been, title, href }: { been: Been; title: string; href: string | null }) {
  const map = been.codes.length ? listMap(been.codes.map((country) => ({ done: true, country })), { aspect: 2 }) : null;
  if (!map) return null;
  const n = "font-display text-[19px] font-semibold tracking-[-0.03em]", box = "block overflow-hidden rounded-card border border-edge bg-card";
  const inside = (
    <>
      <span className="block aspect-[2]" style={{ background: "color-mix(in srgb, var(--tint) 35%, var(--card))" }}><StillMap map={map} label={title} /></span>
      <span className="flex min-h-[52px] items-center border-t border-line px-4">
        <span className="flex-1"><b className={n}>{num(been.codes.length)}</b> <span className="text-mut">{been.codes.length === 1 ? "country" : "countries"}</span>
          {been.cities > 0 && <><b className={`ml-5 ${n}`}>{num(been.cities)}</b> <span className="text-mut">{been.cities === 1 ? "city" : "cities"}</span></>}</span>
        {href && <CaretRight size={16} className="text-mut" aria-hidden />}
      </span>
    </>
  );
  return (
    <section aria-labelledby="been">
      <h2 id="been" className={`${H2} mb-2 px-1`}>{title}</h2>
      {href ? <Link href={href} className={`${box} hover:bg-bg`}>{inside}</Link> : <div className={box}>{inside}</div>}
    </section>
  );
}

function Top({ p, left, right, about, friend }: { p: Profile; left: ReactNode; right: ReactNode; /** On your own: what a tap on the name changes. */ about?: (name: ReactNode) => ReactNode; friend?: ReactNode }) {
  const count = "inline-flex min-h-11 items-center gap-1 -my-2.5";
  const things = <><b className="font-semibold text-ink">{num(p.things)}</b> {p.things === 1 ? "thing" : "things"}</>;
  const lists = <><b className="font-semibold text-ink">{num(p.listCount)}</b> {p.listCount === 1 ? "list" : "lists"}</>;
  const friends = <><b className="font-semibold text-ink">{num(p.friends)}</b> {p.friends === 1 ? "friend" : "friends"}</>;
  const name = (
    <>
      <h1 className="mt-3.5 font-display text-[30px] font-bold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere] desk:mt-0 desk:text-[38px]">{p.name}</h1>
      {p.bio ? <p className="mx-auto mt-2 max-w-md text-[15px] text-mut [overflow-wrap:anywhere] desk:mx-0 desk:max-w-xl">{p.bio}</p>
        : p.mine && <p className="mt-1 flex min-h-11 items-center justify-center gap-1.5 text-[15px] font-medium text-acc desk:justify-start"><Plus size={16} weight="bold" aria-hidden />Add a line about you</p>}
    </>
  );
  return (
    <div className="relative desk:flex desk:flex-row-reverse desk:items-center desk:gap-6">
      <div className="absolute inset-x-0 top-0 flex justify-between desk:static desk:shrink-0 desk:gap-2.5">{left}{right && <span className="ml-auto">{right}</span>}</div>
      <div className="flex flex-col items-center text-center desk:min-w-0 desk:flex-1 desk:flex-row desk:gap-7 desk:text-left">
        {p.mine ? <PhotoPicker name={p.name} photo={p.photo} />
          : <span className="flex rounded-full ring-4 ring-card outline outline-1 outline-offset-4 outline-cl"><Round name={p.name} username={p.username} photo={p.photo} /></span>}
        <div className="w-full min-w-0">
          {about ? about(name) : name}
          {p.place && <p className={`flex items-center justify-center gap-1.5 text-[15px] text-mut desk:justify-start ${p.mine && !p.bio ? "" : "mt-1.5"}`}><Flag code={p.place.code} size={18} now />{p.place.city ?? p.place.country}</p>}
          <p className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-mut desk:justify-start">
            {p.mine ? <Link href="/diary" className={count}>{things}</Link> : <span className={count}>{things}</span>}
            {p.mine || p.open ? <a href="#lists" className={count}>{lists}</a> : <span className={count}>{lists}</span>}
            {p.mine
              ? <Link href="/friends" className={count}>
                  {p.friends > 0 || p.asks > 0 ? friends : <span className="font-medium text-acc">Add friends</span>}
                  {p.asks > 0 && <span className="ml-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--b2)] px-1.5 text-xs font-semibold text-white"
                    aria-label={`${p.asks} waiting for your answer`}>{p.asks}</span>}
                </Link>
              : p.friends > 0 && <span className={count}>{friends}{p.common > 0 && <CommonFriends username={p.username} n={p.common} className="ml-1.5 min-h-11" />}</span>}
          </p>
          {friend}
        </div>
      </div>
    </div>
  );
}

/** On a computer: the lists you made, as small cards below all your lists. */
function MadeByMe({ lists }: { lists: ProfileList[] }) {
  const made = lists.filter((l) => l.rule.made);
  if (!made.length) return null;
  return (
    <div className="mt-8 hidden desk:block">
      <div className="mb-3 flex items-center justify-between"><h2 className={H2}>Made by me</h2><Link href="/made" className="-my-2.5 inline-flex min-h-11 items-center text-[15px] font-medium text-acc">See all</Link></div>
      <ul className="grid grid-cols-2 gap-3.5 min-[1360px]:grid-cols-3">
        {made.slice(0, 3).map((l, i) => (
          <li key={l.id} className={i > 1 ? "hidden min-[1360px]:block" : ""}><Link href={`/l/${l.slug}`} className="flex min-h-[72px] items-center gap-3 rounded-[16px] bg-card p-3 hover:bg-segb">
            <CategoryTile categoryKey={l.categoryKey} look={l.look} size={44} /><span className="line-clamp-2 min-w-0 text-[14.5px] font-semibold leading-tight">{l.name}</span>
          </Link></li>
        ))}
      </ul>
    </div>
  );
}

const whoIs = (p: Profile): Person => ({ name: p.name, username: p.username, photo: p.photo, mine: p.mine });

async function Mine({ p }: { p: Profile }) {
  const lists = p.lists.filter((l) => !l.hidden), who = whoIs(p), path = `/u/${p.username}`;
  // Nothing pinned yet and something to choose from: five stand ready, once (Alex, 28 Dec 2026).
  const offer = !p.layout.pinsAsked && p.things >= SOME && p.layout.parts.includes("pins") && lists.every((l) => l.pin == null) ? readyPins(lists, 4) : [];
  const ideasOf = offer.length ? lists.filter((l) => l.done > 1 && l.open !== false).slice(0, 8).map((l) => l.id) : [];
  const [facts, diary, later, place, today, ideas] = await Promise.all([getPinnedFacts(p.username), getDiaryTop(), getLaterTop(), getMyPlace(), todayHere(),
    ideasOf.length ? getStatIdeas(ideasOf, []).catch(() => []) : []]);
  const pins = pinned(p.lists, facts, p.layout.pins), any = pins.length > 0, some = p.things >= SOME;
  const ready: Ready | null = offer.length && !any ? { lists: offer.map((l) => l.id), stats: ideas, asked: ideasOf.length } : null;
  const picker = <PinPicker lists={lists} facts={facts} who={who} max={MAX_PINS} empty={!any} ready={ready} />;
  const badge = badgeToOffer(p.lists, facts.length), days = diaryDays(diary.rows, today);
  const laterRow = (later.things > 0 || !p.things) && (
    <Link href="/later" className="flex min-h-14 items-center gap-3 rounded-card border border-edge bg-card px-4 hover:bg-bg">
      <Heart size={23} weight="fill" className="text-acc" aria-hidden />
      <span className="flex-1 font-medium">For later</span>
      <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{num(later.things)}</span>
      <CaretRight size={16} className="text-mut" aria-hidden />
    </Link>
  );
  const parts: Partial<Record<Part, ReactNode>> = {
    pins: any ? <PinsPart pins={pins} line={!p.layout.pins.length} who={who} end={picker} /> : some && lists.length > 0 && picker,
    lists: (
      <section aria-labelledby="lists">
        <h2 id="lists" className={`${H2} mb-2 scroll-mt-24 px-1`}>My lists</h2>
        {lists.length ? <><ListRows lists={lists} who={who} look={getListsToLook()} /><MadeByMe lists={lists} /></> : (
          <p className="rounded-card border border-edge bg-card px-4 py-4 text-sm text-mut">
            {p.lists.length ? "Your lists are all off your profile." : <Link href="/explore" className="font-medium text-acc">Find a list in Explore</Link>}
          </p>
        )}
      </section>
    ),
    map: p.been && p.been.codes.length > 0 && <MapPart been={p.been} title="Where you’ve been" href={p.been.slug && `/l/${p.been.slug}`} />,
    later: laterRow,
    diary: (
      <section aria-labelledby="diary" className="desk:rounded-[20px] desk:bg-[var(--fill)] desk:p-5">
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 id="diary" className={H2}>Diary</h2>
          {diary.matched > 0 && <Link href="/diary" className="-my-3 inline-flex min-h-11 items-center text-sm font-medium text-acc">All {num(diary.matched)}</Link>}
        </div>
        {days.length ? <DiaryDays days={days} last={diary.matched > diary.rows.length ? diary.rows.at(-1)!.id : null} /> : (
          <p className="rounded-card border border-edge bg-card px-4 py-4 text-sm text-mut">
            {diary.failed ? "Your diary didn't load. Reload to try again." : "Nothing logged yet"}
          </p>
        )}
      </section>
    ),
  };
  const top = (
    <Top p={p} left={<ProfileButtons share={<ShareProfile path={path} title={p.name} />} />} right={null}
      about={(name) => <AboutTap me={{ name: p.name, username: p.username, bio: p.bio ?? "" }} place={place}>{name}</AboutTap>} />
  );
  return (
    <>
      <NotWhileArranging>
        <Columns top={top} below={badge && !ready && <BadgeOffer key={badge.id} listId={badge.id} name={badge.name}><Badge categoryKey={badge.categoryKey} look={badge.look} size={44} /></BadgeOffer>} parts={parts} order={p.layout.parts} />
      </NotWhileArranging>
      <ArrangeProfile path={path} who={who} lists={p.lists} facts={facts} layout={p.layout} sees={p.sees!} pins={picker} />
    </>
  );
}

/** Somebody else's profile, or your own the way they see it (`mine`). */
async function Theirs({ p, mine = false }: { p: Profile; mine?: boolean }) {
  const [facts, maker, user, see] = await Promise.all([mine ? getPinnedFacts(p.username, true) : getPinnedFacts(p.username), getMakerPage(p.username), getUser(), getFriendsGet()]);
  const signedIn = !!user, first = p.name.split(" ")[0], who = whoIs(p), pins = pinned(p.lists, facts, p.layout.pins);
  const friend = <FriendButton username={p.username} name={p.name} photo={p.photo} state={p.state} signedIn={signedIn || mine} see={see} lists={listsToFollow(p)} />;
  const lists = p.open && p.lists.length > 0 && (
    <section aria-labelledby="lists">
      <h2 id="lists" className={`${H2} mb-2 scroll-mt-24 px-1`}>{p.ticks ? "Lists, tap one to compare" : "Follows"}</h2>
      <ListRows lists={p.lists} who={who} others compareWith={p.ticks ? p.username : undefined} />
    </section>
  );
  // Whoever makes lists for others: their covers first.
  if (maker) return <div className="desk:mx-auto desk:max-w-[1160px] desk:px-8 desk:pt-8"><MakerProfile m={maker} signedIn={signedIn} friend={signedIn ? friend : null}>{lists && <div className="mx-auto mt-8 max-w-[640px]">{lists}</div>}</MakerProfile></div>;
  const parts: Partial<Record<Part, ReactNode>> = {
    pins: pins.length > 0 && <PinsPart pins={pins} line={!p.layout.pins.length} who={who} />,
    lists,
    map: p.been && p.been.codes.length > 0 && <MapPart been={p.been} title={`Where ${first} has been`} href={p.been.slug && (p.ticks && p.lists.some((l) => l.slug === p.been!.slug) ? `/u/${p.username}/l/${p.been.slug}` : `/l/${p.been.slug}`)} />,
  };
  const top = (
    <Top p={p} friend={friend} right={<ShareTheirs path={`/u/${p.username}`} name={p.name} />}
      left={signedIn || mine ? <BackButton /> : <Link href="/" className="font-display text-[21px] font-semibold lowercase tracking-[-0.03em] desk:hidden">{APP_NAME}</Link>} />
  );
  return (
    <>
      <Columns top={top} parts={parts} order={p.layout.parts} />
      {!p.open && !p.lists.length && !facts.length && <p className="mt-10 text-center text-sm text-mut">{p.name} keeps the rest private.</p>}
    </>
  );
}
