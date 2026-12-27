"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UsersThree } from "@phosphor-icons/react";
import { giveList, removeOwnList } from "@/app/own-list-actions";
import { useChange, Wrong } from "@/components/make/edit-list";
import { Round } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import type { OwnList, Person } from "@/lib/own-lists";

const names = (people: Person[]) => {
  const n = people.slice(0, 2).map((p) => p.name), more = people.length - n.length;
  return more ? `${n.join(", ")} and ${more} ${more === 1 ? "other" : "others"}` : n.join(" and ");
};

/** Taking your list away. When others help with it, one of them can go on with it instead. */
export function RemoveList({ list, people }: { list: OwnList; people: Person[] }) {
  const router = useRouter(), { error, pending, run } = useChange();
  const [sure, setSure] = useState(false), [open, setOpen] = useState(false), [to, setTo] = useState<string | null>(people[0]?.id ?? null);
  const together = people.length > 0 && !list.taken_down;
  const others = !list.followers ? "" : list.followers === 1 ? " 1 follower keeps a copy without your name." : ` ${list.followers.toLocaleString("en")} followers keep a copy without your name.`;
  const gone = (said: string) => run(() => removeOwnList(list.id), said, () => router.replace("/"));
  const chosen = people.find((p) => p.id === to);
  const option = "flex min-h-16 cursor-pointer items-center gap-3 rounded-card border bg-card px-4 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-acc";
  return (
    <div className="text-center">
      <button type="button" disabled={pending} aria-haspopup={together ? "dialog" : undefined} onBlur={() => setSure(false)} className="min-h-11 px-3 font-medium text-bad"
        onClick={() => (together ? setOpen(true) : sure ? gone("Your list is gone. Your logs stay") : setSure(true))}>{sure ? "Tap again to remove it for good" : "Remove this list"}</button>
      {sure && <p className="text-sm text-mut" role="status">Your logs stay.{others}</p>}
      {!open && <Wrong text={error} />}
      {open && (
        <Sheet title="Remove this list?" sub={`${names(people)} ${people.length === 1 ? "helps" : "help"} with it. Your logs stay.`} onClose={() => setOpen(false)}>
          <div role="radiogroup" aria-label="What happens with it" className="grid grid-cols-1 gap-2 text-left">
            {people.map((p) => (
              <label key={p.id} className={`${option} ${to === p.id ? "border-acc" : "border-cl"}`}>
                <input type="radio" name="goes" className="sr-only" checked={to === p.id} onChange={() => setTo(p.id)} />
                <Round name={p.name} username={p.username ?? undefined} photo={p.photo} size={36} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block font-medium">Give it to {p.name}</span><span className="block text-sm text-mut">They become the maker, you leave</span></span>
              </label>
            ))}
            <label className={`${option} ${to === null ? "border-acc" : "border-cl"}`}>
              <input type="radio" name="goes" className="sr-only" checked={to === null} onChange={() => setTo(null)} />
              <span aria-hidden className="grid size-9 shrink-0 place-items-center text-mut"><UsersThree size={24} /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium">Remove it for everybody</span><span className="block text-sm text-mut">Also for {names(people)}.{others}</span></span>
            </label>
          </div>
          <div className="mt-4 pb-1"><Wrong text={error} />
            <button type="button" disabled={pending} onClick={() => (chosen ? run(() => giveList(list.id, chosen.id), `${chosen.name} is the maker now`, () => router.replace("/")) : gone("The list is gone. Your logs stay"))}
              className={chosen ? "btn flex min-h-12 w-full items-center justify-center" : "flex min-h-12 w-full items-center justify-center rounded-button bg-segb font-semibold text-bad disabled:opacity-50"}>{chosen ? `Give it to ${chosen.name}` : "Remove it for everybody"}</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
