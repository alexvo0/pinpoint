import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { PageTop } from "@/components/page-top";
import { LoadingRows } from "@/components/loading";
import { AnswerButtons } from "@/components/profile/friend-button";
import { FriendsSee } from "@/components/profile/friends-see";
import { Round } from "@/components/profile/round";
import { FriendsNews } from "@/components/friends-news";
import { FindFriends, InviteRow, KnownRow } from "@/components/friends-find";
import { getMyProfile } from "@/lib/data";
import { getFriendsNews, getMayKnow, getMyFriends, getMyInvite, type Friend } from "@/lib/profile";

export const metadata: Metadata = { title: "Friends" };

const H2 = "mb-2.5 heading";
const ROWS = "card";

export default function FriendsPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <PageTop title="Friends" back="/me" label="Back to your profile" />
      <Suspense fallback={<LoadingRows rows={3} className="mt-4" />}>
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
  const [me, { asks, friends, failed }, news, maybe, code] = await Promise.all([getMyProfile(), getMyFriends(), getFriendsNews(), getMayKnow(), getMyInvite()]);
  if (!me) redirect("/login?next=/friends");
  if (failed) return <p className="px-5 py-8 text-center text-sm text-mut">This didn&rsquo;t load. Reload to try again.</p>;
  const row = "flex min-h-[64px] min-w-0 flex-1 items-center gap-3.5 px-4 py-2";
  return (
    <FindFriends>
      {code && <InviteRow code={code} />}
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
          <FriendsSee className="mt-2 px-1" />
        </section>
      )}
      <FriendsNews news={news} />
      {maybe.length > 0 && (
        <section className="mt-5" aria-labelledby="maybe">
          <h2 id="maybe" className={H2}>You may know</h2>
          <ul className={ROWS}>{maybe.map((p) => <KnownRow key={p.username} p={p} />)}</ul>
        </section>
      )}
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
    </FindFriends>
  );
}
