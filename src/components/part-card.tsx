import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { CategoryTile } from "@/components/icon";
import { FollowPartButton, type Tracks } from "@/components/follow-button";
import { plural, type ListLook } from "@/lib/categories";
import type { OnScreen } from "@/lib/list-parts";
import { showsTotal, usualTotal, type TotalRule } from "@/lib/total";

type Of = { id: string; name: string; categoryKey: string | null; look: ListLook; signedIn: boolean; followed: boolean; followsWhole: boolean; listOnHome: boolean; tracks: Tracks; rule: TotalRule; /** You hid the list. */ showsOthers: boolean; hidden: boolean };

/** Follow, for a part that can be followed. */
export function FollowPart({ list, at }: { list: Of; at: OnScreen }) {
  if (!at.part || !(at.part.can || at.part.on)) return null;
  return <FollowPartButton key={at.part.id} listId={list.id} name={list.name} part={at.part} called={at.name} followed={list.followed} whole={list.followsWhole} onHome={list.listOnHome}
    total={{ now: showsTotal(at, list.rule), usual: usualTotal(at, list.rule) }} tracks={list.tracks} hidden={list.showsOthers ? list.hidden : null} />;
}

/** The part you look at, as the list it is, below the pills. A tap opens it as a list of its own (Alex, 25 Dec 2026).
 *  A type in a place ("Art museums in Amsterdam") is only what you filtered on: nothing to open or follow. */
export function PartCard({ list, at, href }: { list: Of; at: OnScreen; /** Of the part as a list. */ href: string }) {
  // "34 models": that they are cars is in the name.
  const n = at.total.toLocaleString("en"), things = plural(list.categoryKey, at.total).replace(/^car /, "");
  return (
    <section aria-label={at.name} className={`relative mt-3 flex items-center gap-3 rounded-card border border-edge bg-card px-3.5 py-3 ${at.part ? "hover:border-ring" : ""}`}>
      <CategoryTile categoryKey={list.categoryKey} look={list.look} size={40} />
      <div className="min-w-0 flex-1">
        <h2 className="line-clamp-2 text-base font-medium leading-snug [overflow-wrap:anywhere]">
          {at.part ? <Link href={href} className="after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-acc">{at.name}</Link> : at.name}
        </h2>
        <p className="flex items-center gap-1 text-sm text-mut">{at.part ? <>{at.large ? "See as a list" : `A list of ${n} ${things}`}<CaretRight size={13} weight="bold" aria-hidden /></> : `${n} ${things}`}</p>
      </div>
      <div className="relative z-[1] empty:hidden"><FollowPart list={list} at={at} /></div>
    </section>
  );
}
