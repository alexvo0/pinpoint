import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaretRight, Heart } from "@phosphor-icons/react/dist/ssr";
import { Flag } from "@/components/flag";
import { ArrangeProfile, NotWhileArranging, ProfileButtons } from "@/components/profile/arrange";
import { BadgeOffer } from "@/components/profile/badge-offer";
import { DiaryRows } from "@/components/profile/diary-rows";
import { FriendButton } from "@/components/profile/friend-button";
import { ListRows } from "@/components/profile/list-rows";
import { PhotoPicker } from "@/components/profile/photo-picker";
import { PinPicker } from "@/components/profile/pin-picker";
import { Badge, PinRow } from "@/components/profile/pins";
import { Round } from "@/components/profile/round";
import { ShareProfile } from "@/components/profile/share-profile";
import { Notices } from "@/components/profile/notices";
import { MakerProfile } from "@/components/profile/maker-page";
import { getUser } from "@/lib/data";
import { getListsToLook, getMakerPage, getNotices } from "@/lib/own-lists-data";
import { badgeToOffer, getDiary, getDiaryTop, getPinnedFacts, getProfile, MAX_PINS, type Profile } from "@/lib/profile";
import { columns, pinned, type Part } from "@/lib/profile-layout";

export async function generateMetadata({ params }: PageProps<"/u/[username]">): Promise<Metadata> {
  const p = await getProfile((await params).username);
  // People share their profile themselves; search engines stay out.
  return { title: p?.name ?? "Profile", robots: { index: false } };
}

export default function ProfilePage({ params, searchParams }: PageProps<"/u/[username]">) {
  return (
    <main>
      <div className="mx-auto max-w-[1160px] px-4 pt-5 desk:px-6 desk:pt-8">
        <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
          <ProfileContent params={params} searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

const H2 = "text-sm font-medium text-mut";
const num = (n: number) => n.toLocaleString("en");

async function ProfileContent({ params, searchParams }: PageProps<"/u/[username]">) {
  const { username } = await params;
  const [p, facts, maker, user, sp] = await Promise.all([getProfile(username), getPinnedFacts(username), getMakerPage(username), getUser(), searchParams]);
  if (!p) notFound();
  // Whoever makes lists for others: their covers first. Their own look at it is ?look=1.
  if (maker && (!p.mine || sp.look === "1")) return <MakerProfile m={maker} mine={p.mine} signedIn={!!user} friend={!p.mine && user ? <FriendButton username={p.username} name={p.name} state={p.state} /> : null}>{!p.mine && p.open && <Theirs p={p} />}</MakerProfile>;
  const pins = pinned(p.lists, facts, p.layout.pins), any = pins.length > 0;
  const picker = p.mine && <PinPicker lists={p.lists.filter((l) => !l.hidden)} facts={facts} max={MAX_PINS} empty={!any} />;
  const badge = p.mine ? badgeToOffer(p.lists, facts.length) : null;
  return (
    <>
      <div className="relative desk:flex desk:min-h-[132px] desk:items-center desk:gap-7">
        <Top p={p} />
        <NotWhileArranging>{badge && (
          <div className="desk:hidden">
            <BadgeOffer key={badge.id} listId={badge.id} name={badge.name}><Badge categoryKey={badge.categoryKey} look={badge.look} size={44} /></BadgeOffer>
          </div>
        )}
        {(any || (p.mine && p.lists.length > 0)) && (
          <section aria-labelledby="pinned" className="mt-6 min-w-0 desk:mt-0 desk:flex desk:flex-1 desk:items-center desk:justify-end desk:gap-5">
            <div className={`mb-2.5 flex items-center justify-between px-1 desk:order-2 desk:mb-0 desk:shrink-0 desk:px-0 ${any ? "" : "sr-only"}`}>
              <h2 id="pinned" className={`${H2} desk:sr-only`}>Pinned</h2>
              {any && picker}
            </div>
            {any ? <div className="min-w-0 desk:flex-1"><PinRow pins={pins} line={!p.layout.pins.length} /></div> : picker}
          </section>
        )}</NotWhileArranging>
      </div>
      <NotWhileArranging>{badge && (
        <div className="hidden desk:block">
          <BadgeOffer key={badge.id} listId={badge.id} name={badge.name}><Badge categoryKey={badge.categoryKey} look={badge.look} size={44} /></BadgeOffer>
        </div>
      )}</NotWhileArranging>
      {p.mine ? <><NotWhileArranging><Mine p={p} /></NotWhileArranging><ArrangeProfile lists={p.lists} facts={facts} layout={p.layout} pins={picker} /></> : <Theirs p={p} />}
    </>
  );
}

function Top({ p }: { p: Profile }) {
  const count = "inline-flex min-h-11 items-center gap-1 -my-2.5";
  const things = <><b className="font-semibold text-ink">{num(p.things)}</b> {p.things === 1 ? "thing" : "things"}</>;
  const lists = <><b className="font-semibold text-ink">{num(p.listCount)}</b> {p.listCount === 1 ? "list" : "lists"}</>;
  const friends = <><b className="font-semibold text-ink">{num(p.friends)}</b> {p.friends === 1 ? "friend" : "friends"}</>;
  return (
    <>
      <div className="flex flex-col items-center text-center desk:max-w-[330px] desk:shrink-0 desk:flex-row desk:gap-5 desk:text-left">
        {p.mine
          ? <PhotoPicker name={p.name} photo={p.photo} />
          : <span className="flex rounded-full ring-4 ring-card outline outline-1 outline-offset-4 outline-cl"><Round name={p.name} username={p.username} photo={p.photo} /></span>}
        <div className="min-w-0">
          <h1 className="mt-3.5 font-display text-[30px] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere] desk:mt-0">{p.name}</h1>
          {p.place && (
            <p className="mt-2 flex items-center justify-center gap-1.5 text-[15px] text-mut desk:justify-start">
              <Flag code={p.place.code} size={18} />{p.place.city ?? p.place.country}
            </p>
          )}
          {p.bio && <p className="mt-2 max-w-md text-[15px] text-mut">{p.bio}</p>}
          <p className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-mut desk:justify-start desk:gap-4">
            {p.mine ? <Link href="/diary" className={count}>{things}</Link> : <span className={count}>{things}</span>}
            {p.mine || p.open ? <a href="#lists" className={count}>{lists}</a> : <span className={count}>{lists}</span>}
            {p.mine
              ? <Link href="/friends" className={count}>
                  {p.friends > 0 || p.asks > 0 ? friends : <span className="font-medium text-acc">Add friends</span>}
                  {p.asks > 0 && <span className="ml-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--b2)] px-1.5 text-xs font-semibold text-white"
                    aria-label={`${p.asks} waiting for your answer`}>{p.asks}</span>}
                </Link>
              : p.friends > 0 && <span className={count}>{friends}</span>}
          </p>
          {!p.mine && <FriendButton username={p.username} name={p.name} state={p.state} />}
        </div>
      </div>
      {p.mine && (
        <div className="absolute inset-x-0 top-0 flex justify-between desk:static desk:order-3 desk:ml-auto desk:shrink-0 desk:gap-2">
          <ProfileButtons share={<ShareProfile path={`/u/${p.username}`} title={p.name} />} />
        </div>
      )}
    </>
  );
}

async function Mine({ p }: { p: Profile }) {
  const [notices, look, diary, later] = await Promise.all([getNotices(), getListsToLook(), getDiaryTop(), getDiary({ status: "wishlisted", limit: 0 })]);
  const lists = p.lists.filter((l) => !l.hidden);
  const part: Record<Part, ReactNode> = {
    lists: (
      <section key="lists" aria-labelledby="lists">
        <h2 id="lists" className={`${H2} mb-2 scroll-mt-24 px-1`}>My lists</h2>
        {lists.length ? <ListRows lists={lists} look={look} /> : (
          <p className="rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">
            {p.lists.length ? "Your lists are all off your profile." : <>Lists you follow stand here. <Link href="/explore" className="font-medium text-acc">Find one in Explore</Link>.</>}
          </p>
        )}
      </section>
    ),
    later: (
      <Link key="later" href="/later" className="flex min-h-14 items-center gap-3 rounded-card border border-cl bg-card px-4 hover:bg-bg">
        <Heart size={23} weight="fill" className="text-acc" aria-hidden />
        <span className="flex-1 font-medium">For later</span>
        <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{num(later.things)}</span>
        <CaretRight size={16} className="text-mut" aria-hidden />
      </Link>
    ),
    diary: (
      <section key="diary" aria-labelledby="diary">
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 id="diary" className={H2}>Diary</h2>
          {diary.matched > 0 && <Link href="/diary" className="-my-3 inline-flex min-h-11 items-center text-sm font-medium text-acc">All {num(diary.matched)}</Link>}
        </div>
        {diary.rows.length ? <DiaryRows rows={diary.rows} /> : (
          <p className="rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">
            {diary.failed ? "Your diary didn't load. Reload to try again." : "What you log stands here, newest first."}
          </p>
        )}
      </section>
    ),
  };
  const cols = columns(p.layout.parts);
  return (
    <div className="mt-8">
      <Notices items={notices} />
      <div className={`grid gap-7 desk:items-start desk:gap-10 ${cols.length > 1 ? "desk:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]" : "desk:mx-auto desk:max-w-[720px]"}`}>
        {cols.map((c) => <div key={c.join()} className="space-y-3.5">{c.map((k) => part[k])}</div>)}
      </div>
    </div>
  );
}

function Theirs({ p }: { p: Profile }) {
  if (!p.open) return p.lists.length ? null : <p className="mt-10 text-center text-sm text-mut">{p.name} keeps the rest private.</p>;
  if (!p.lists.length) return null;
  return (
    <div className="mt-8 max-w-[640px] desk:mx-auto">
      <h2 id="lists" className={`${H2} mb-2.5 scroll-mt-24 px-1`}>{p.state === "friends" ? "Lists, tap one to compare" : "Follows"}</h2>
      <ListRows lists={p.lists} others compareWith={p.state === "friends" ? p.username : undefined} />
    </div>
  );
}
