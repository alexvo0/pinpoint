import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaretRight, GearSix, Heart } from "@phosphor-icons/react/dist/ssr";
import { Flag } from "@/components/flag";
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
import { getNotices } from "@/lib/own-lists-data";
import { badgeToOffer, getDiary, getDiaryTop, getPinnedFacts, getProfile, MAX_PINS, type Profile } from "@/lib/profile";

export async function generateMetadata({ params }: PageProps<"/u/[username]">): Promise<Metadata> {
  const p = await getProfile((await params).username);
  // People share their profile themselves; search engines stay out.
  return { title: p?.name ?? "Profile", robots: { index: false } };
}

export default function ProfilePage({ params }: PageProps<"/u/[username]">) {
  return (
    <main>
      <div className="mx-auto max-w-[1160px] px-4 pt-5 desk:px-6 desk:pt-8">
        <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
          <ProfileContent params={params} />
        </Suspense>
      </div>
    </main>
  );
}

const H2 = "text-sm font-medium text-mut";
const num = (n: number) => n.toLocaleString("en");

async function ProfileContent({ params }: { params: PageProps<"/u/[username]">["params"] }) {
  const { username } = await params;
  const [p, facts] = await Promise.all([getProfile(username), getPinnedFacts(username)]);
  if (!p) notFound();
  const pins = p.lists.filter((l) => l.pin != null);
  const badge = p.mine ? badgeToOffer(p.lists, facts.length) : null;
  return (
    <>
      <div className="relative desk:flex desk:min-h-[132px] desk:items-center desk:gap-7">
        <Top p={p} />
        {badge && (
          <div className="desk:hidden">
            <BadgeOffer key={badge.id} listId={badge.id} name={badge.name}><Badge categoryKey={badge.categoryKey} look={badge.look} size={44} /></BadgeOffer>
          </div>
        )}
        {(pins.length + facts.length > 0 || (p.mine && p.lists.length > 0)) && (
          <section aria-labelledby="pinned" className="mt-6 min-w-0 desk:mt-0 desk:flex desk:flex-1 desk:items-center desk:justify-end desk:gap-5">
            <div className={`mb-2.5 flex items-center justify-between px-1 desk:order-2 desk:mb-0 desk:shrink-0 desk:px-0 ${pins.length + facts.length ? "" : "sr-only"}`}>
              <h2 id="pinned" className={`${H2} desk:sr-only`}>Pinned</h2>
              {p.mine && pins.length + facts.length > 0 && <PinPicker lists={p.lists.filter((l) => !l.hidden)} facts={facts} max={MAX_PINS} empty={false} />}
            </div>
            {pins.length + facts.length > 0
              ? <div className="min-w-0 desk:flex-1"><PinRow lists={p.lists} facts={facts} /></div>
              : <PinPicker lists={p.lists.filter((l) => !l.hidden)} facts={[]} max={MAX_PINS} empty />}
          </section>
        )}
      </div>
      {badge && (
        <div className="hidden desk:block">
          <BadgeOffer key={badge.id} listId={badge.id} name={badge.name}><Badge categoryKey={badge.categoryKey} look={badge.look} size={44} /></BadgeOffer>
        </div>
      )}
      {p.mine ? <Mine p={p} /> : <Theirs p={p} />}
    </>
  );
}

function Top({ p }: { p: Profile }) {
  const round = "inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card hover:bg-bg";
  const count = "inline-flex min-h-11 items-center gap-1 -my-2.5";
  const things = <><b className="font-semibold text-ink">{num(p.things)}</b> {p.things === 1 ? "thing" : "things"}</>;
  const lists = <><b className="font-semibold text-ink">{num(p.listCount)}</b> {p.listCount === 1 ? "list" : "lists"}</>;
  const friends = <><b className="font-semibold text-ink">{num(p.friends)}</b> {p.friends === 1 ? "friend" : "friends"}</>;
  return (
    <>
      <div className="flex flex-col items-center text-center desk:max-w-[330px] desk:shrink-0 desk:flex-row desk:gap-5 desk:text-left">
        {p.mine
          ? <PhotoPicker name={p.name} photo={p.photo} />
          : <span className="flex rounded-full ring-4 ring-card outline outline-1 outline-offset-4 outline-cl"><Round name={p.name} photo={p.photo} /></span>}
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
        <div className="absolute inset-x-0 top-0 flex justify-between desk:static desk:order-3 desk:shrink-0 desk:gap-2">
          <ShareProfile path={`/u/${p.username}`} title={p.name} />
          <Link href="/settings" aria-label="Settings" className={round}><GearSix size={22} aria-hidden /></Link>
        </div>
      )}
    </>
  );
}

async function Mine({ p }: { p: Profile }) {
  const [notices, diary, later] = await Promise.all([getNotices(), getDiaryTop(), getDiary({ status: "wishlisted", limit: 0 })]);
  return (
    <div className="mt-8 grid gap-7 desk:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] desk:items-start desk:gap-10">
      <div>
        <Notices items={notices} />
        <h2 id="lists" className="mb-3 scroll-mt-24 px-1 font-display text-2xl font-semibold leading-tight tracking-[-0.03em] desk:text-[28px]">My lists</h2>
        {p.lists.length ? <ListRows lists={p.lists} /> : (
          <p className="rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">
            Lists you follow stand here. <Link href="/explore" className="font-medium text-acc">Find one in Explore</Link>.
          </p>
        )}
        <Link href="/later" className="mt-3.5 flex min-h-14 items-center gap-3 rounded-card border border-cl bg-card px-4 hover:bg-bg">
          <Heart size={23} weight="fill" className="text-acc" aria-hidden />
          <span className="flex-1 font-medium">For later</span>
          <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{num(later.things)}</span>
          <CaretRight size={16} className="text-mut" aria-hidden />
        </Link>
      </div>
      <section aria-labelledby="diary">
        <div className="mb-1.5 flex items-center justify-between px-1 desk:min-h-[35px]">
          <h2 id="diary" className={H2}>Diary</h2>
          {diary.matched > 0 && <Link href="/diary" className="-my-3 inline-flex min-h-11 items-center text-sm font-medium text-acc">All {num(diary.matched)}</Link>}
        </div>
        {diary.rows.length ? <DiaryRows rows={diary.rows} /> : (
          <p className="rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">
            {diary.failed ? "Your diary didn't load. Reload to try again." : "What you log stands here, newest first."}
          </p>
        )}
      </section>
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
