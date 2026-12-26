import Link from "next/link";
import { CategoryIcon } from "@/components/icon";
import { Round } from "@/components/profile/round";
import { RatingStars } from "@/components/rating";
import { category, hueVars } from "@/lib/categories";
import type { FriendNews } from "@/lib/profile";

/** What your friends did lately, in one row you can swipe: one card per friend per day. Nothing when there is nothing. */
export function FriendsNews({ news, big = false }: { news: FriendNews[]; big?: boolean }) {
  if (!news.length) return null;
  return (
    <section aria-label="What your friends did" className="mt-4">
      <h2 className={big ? "mb-2.5 px-1 font-display text-xl font-semibold tracking-[-0.03em] desk:text-[22px]" : "mb-2.5 px-1 text-sm font-medium text-mut"}>What your friends did</h2>
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:scroll-px-0 desk:px-0 desk:pb-2 desk:[scrollbar-width:thin]">
        {news.map((n) => {
          const c = category(n.type), v = hueVars(c.hue);
          return (
            <li key={`${n.username} ${n.when} ${n.entityId}`} className="flex w-[196px] shrink-0 snap-start flex-col rounded-card border border-cl bg-card">
              <Link href={`/u/${n.username}`} className="flex min-h-12 items-center gap-2 px-3 pt-1.5">
                <Round name={n.name} username={n.username} photo={n.photo} size={28} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{n.name}</span>
                <span className="shrink-0 text-xs text-mut">{n.when}</span>
              </Link>
              <Link href={`/e/${n.entityId}/${n.slug}`} className="flex flex-1 items-start gap-2.5 px-3 pb-3 pt-1">
                <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-tick" style={{ background: v.tint, color: v.deep }}><CategoryIcon name={c.icon} size={18} /></span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[15px] font-medium leading-snug">{n.thing}</span>
                  {n.rating ? <span className="mt-0.5 block"><RatingStars value={n.rating} /></span> : null}
                  {n.more > 0 && <span className="block text-xs text-mut">and {n.more.toLocaleString("en")} more</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
