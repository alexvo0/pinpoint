import { CategoryTile } from "@/components/icon";
import { FollowPartButton } from "@/components/follow-button";
import { countWord, type ListLook } from "@/lib/categories";
import type { OnScreen } from "@/lib/list-parts";

/** The part you look at, as the list it is: its own name, count and Follow, below the pills (Alex, 25 Dec 2026). */
export function PartCard({ list, at }: {
  list: { id: string; name: string; categoryKey: string | null; look: ListLook; signedIn: boolean; followed: boolean; followsWhole: boolean; listOnHome: boolean }; at: OnScreen;
}) {
  return (
    <section aria-label={at.name} className="mt-3 flex items-center gap-3 rounded-card border border-cl bg-card px-3.5 py-3">
      <CategoryTile categoryKey={list.categoryKey} look={list.look} size={40} />
      <div className="min-w-0 flex-1">
        <h2 className="line-clamp-2 text-base font-medium leading-snug [overflow-wrap:anywhere]">{at.name}</h2>
        <p className="text-sm text-mut">A list of {at.total.toLocaleString("en")}{list.signedIn && `, ${at.done.toLocaleString("en")} ${countWord(list.categoryKey)}`}</p>
      </div>
      {list.signedIn && at.part && (at.part.can || at.part.on) && (
        <FollowPartButton key={at.part.id} listId={list.id} name={list.name} part={at.part} called={at.name} followed={list.followed} whole={list.followsWhole} onHome={list.listOnHome} />
      )}
    </section>
  );
}
