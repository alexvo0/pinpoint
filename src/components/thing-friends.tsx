import Link from "next/link";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import { Round } from "@/components/profile/round";
import { RatingStars } from "@/components/rating";
import { didThis } from "@/lib/about";

type Person = { username: string; name: string; photo: string | null; rating: number | null };
const ROUNDS = 4;

/** Friends who logged this thing, with the stars they gave. One friend is one row; more fold open into a row each. */
export function ThingFriends({ friends, label }: { friends: Person[]; label: string | undefined }) {
  if (!friends.length) return null;
  const best = friends.find((f) => f.rating);
  const rounds = (some: Person[]) => (
    <span className="flex shrink-0">
      {some.map((f, i) => <span key={f.username} className={`rounded-full ring-3 ring-card ${i ? "-ml-2.5" : ""}`}><Round name={f.name} username={f.username} photo={f.photo} size={38} /></span>)}
    </span>
  );
  return (
    <section className="mt-6" aria-labelledby="thing-friends">
      <h2 id="thing-friends" className="mb-2 text-sm font-medium text-mut">Friends</h2>
      <div className="overflow-hidden rounded-card border border-cl bg-card">
        {friends.length === 1 ? (
          <Link href={`/u/${friends[0].username}`} className="flex min-h-[64px] items-center gap-3.5 px-4 py-2 hover:bg-bg focus-visible:-outline-offset-2">
            {rounds(friends)}
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b className="font-semibold">{friends[0].name}</b> {didThis(label, 1)}</span>
            {friends[0].rating ? <RatingStars value={friends[0].rating} /> : null}
          </Link>
        ) : (
          <details className="group/friends">
            <summary className="flex min-h-[64px] cursor-pointer list-none items-center gap-3.5 px-4 py-2 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
              {rounds(friends.slice(0, ROUNDS))}
              <span className="min-w-0 flex-1 leading-snug">
                <b className="font-semibold">{friends.length} friends</b> {didThis(label, friends.length)}
                {best?.rating ? <span className="flex flex-wrap items-center gap-x-1.5 text-sm text-mut group-open/friends:hidden">{best.name.split(" ")[0]} gave it <RatingStars value={best.rating} /></span> : null}
              </span>
              <CaretDown size={16} className="shrink-0 text-mut group-open/friends:rotate-180" aria-hidden />
            </summary>
            <ul>
              {friends.map((f) => (
                <li key={f.username} className="border-t border-line">
                  <Link href={`/u/${f.username}`} className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-bg focus-visible:-outline-offset-2">
                    <Round name={f.name} username={f.username} photo={f.photo} size={34} />
                    <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
                    {f.rating ? <RatingStars value={f.rating} /> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
