import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { Back } from "@/components/profile/back";
import { AnswerButtons } from "@/components/profile/friend-button";
import { Round } from "@/components/profile/round";
import { FriendsNews } from "@/components/friends-news";
import { CopyProfileLink } from "@/components/profile/share-profile";
import { getMyProfile } from "@/lib/data";
import { getFriendsNews, getMyFriends, type Friend } from "@/lib/profile";

export const metadata: Metadata = { title: "Friends" };

const H2 = "mb-2.5 px-1 text-sm font-medium text-mut";
const ROWS = "overflow-hidden rounded-card border border-cl bg-card";

export default function FriendsPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <Back href="/me" label="Back to your profile" />
      <h1 className="mt-4 px-1 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Friends</h1>
      <Suspense fallback={<div className="mt-4 h-40 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <FriendsContent />
      </Suspense>
    </main>
  );
}

function Person({ f }: { f: Friend }) {
  return (
    <>
      <Round name={f.name} username={f.username} photo={f.photo} size={42} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{f.name}</span>
        <span className="block truncate text-sm text-mut">{f.username}</span>
      </span>
    </>
  );
}

async function FriendsContent() {
  const [me, { asks, friends, failed }, news] = await Promise.all([getMyProfile(), getMyFriends(), getFriendsNews()]);
  if (!me) redirect("/login?next=/friends");
  if (failed) return <p className="px-5 py-8 text-center text-sm text-mut">This didn&rsquo;t load. Reload to try again.</p>;
  const row = "flex min-h-[64px] min-w-0 flex-1 items-center gap-3.5 px-4 py-2";
  return (
    <>
      {asks.length > 0 && (
        <section className="mt-5" aria-labelledby="asks">
          <h2 id="asks" className={H2}>Want to be friends</h2>
          <ul className={ROWS}>
            {asks.map((f) => (
              <li key={f.username} className="flex items-center border-b border-line pr-3 last:border-b-0">
                {f.page ? <Link href={`/u/${f.username}`} className={`${row} hover:bg-bg focus-visible:-outline-offset-2`}><Person f={f} /></Link> : <span className={row}><Person f={f} /></span>}
                <AnswerButtons username={f.username} name={f.name} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <FriendsNews news={news} />
      {friends.length > 0 && (
        <section className="mt-5" aria-labelledby="friends">
          <h2 id="friends" className={H2}>Your friends</h2>
          <ul className={ROWS}>
            {friends.map((f) => (
              <li key={f.username} className="border-b border-line last:border-b-0">
                <Link href={`/u/${f.username}`} className={`${row} hover:bg-bg focus-visible:-outline-offset-2`}>
                  <Person f={f} /><CaretRight size={16} aria-hidden className="text-mut" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-6 rounded-card border border-cl bg-card px-5 py-6 text-center" aria-labelledby="invite">
        <h2 id="invite" className="font-medium">{friends.length ? "Add more friends" : "Add your first friend"}</h2>
        <p className="mx-auto mb-4 mt-1 max-w-sm text-sm text-mut">Send them the link to your profile. They open it, tap Add friend, and you say yes here.</p>
        <CopyProfileLink path={`/u/${me.username}`} />
      </section>
    </>
  );
}
