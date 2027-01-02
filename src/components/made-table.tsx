"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretDown, ChartLineUp, ChatText, Copy, Globe, Lightbulb, Lock, PencilSimple, Plus, ShareNetwork, UsersThree, Warning } from "@phosphor-icons/react";
import { addToOwnList, looked, removeFromOwnList, settleIdea, settleSuggestion } from "@/app/own-list-actions";
import { Face, TODO } from "@/components/made-face";
import { useChange, Wrong } from "@/components/make/edit-list";
import { ShareOwn } from "@/components/make/share-own";
import { MoreMenu } from "@/components/more-menu";
import type { MadeList, ToDo } from "@/lib/made";

const SEES = { public: { Icon: Globe, label: "Everyone" }, friends: { Icon: UsersThree, label: "Friends" }, private: { Icon: Lock, label: "Only you" } } as const;
const n = (v: number) => v.toLocaleString("en");
/** Name, who sees it, things, followers, to do, three dots. */
const COLS = "desk:grid desk:grid-cols-[minmax(0,1fr)_108px_60px_92px_118px_40px] desk:items-center desk:gap-x-4 wide:grid-cols-[minmax(0,1fr)_128px_76px_112px_136px_40px]";
const STATE = { waiting: "Being checked", taken_down: "Out of sight" } as const;

/** Every list you made as a row of a table, with what there is to do inside the row of its list (Alex, 2 Jan 2027). On a phone the small things stand below the name. */
export function MadeTable({ lists }: { lists: MadeList[] }) {
  return (
    <div className="mt-5 desk:mt-7">
      <div aria-hidden className={`hidden border-b border-line pb-2.5 text-[13.5px] text-mut ${COLS}`}><span>Name</span><span>Who sees it</span><span>Things</span><span>Followers</span></div>
      <ul className="overflow-clip rounded-card bg-card desk:overflow-visible desk:rounded-none desk:bg-transparent">{lists.map((l, i) => <Row key={l.id} list={l} first={lists.findIndex((x) => x.todo.length > 0) === i} />)}</ul>
    </div>
  );
}

function Row({ list: l, first }: { list: MadeList; /** The first one with something to do is open. */ first: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(first), [share, setShare] = useState(false);
  const { Icon, label } = SEES[l.sees], todo = l.todo.length, state = l.state && STATE[l.state];
  const fresh = l.fresh > 0 && <span className="text-[13.5px] font-semibold text-[var(--nature-deep)]" title="New in the last seven days">+{n(l.fresh)}</span>;
  const button = todo > 0 && (
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={`${todo} to do on ${l.name}`} className="-my-2 inline-flex min-h-11 items-center gap-1">
      <span className={TODO}>{todo} to do</span><CaretDown size={15} className={`text-mut transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
    </button>
  );
  return (
    <li className="border-b border-line last:border-b-0 desk:last:border-b">
      <div className={`relative flex items-center gap-3 py-2.5 pl-4 pr-3 desk:min-h-[76px] desk:px-0 ${COLS}`}>
        <span className="flex min-w-0 flex-1 items-center gap-3.5">
          <Face list={l} size={48} />
          <span className="min-w-0 flex-1">
            <Link href={`/l/${l.slug}`} className="line-clamp-2 font-semibold leading-snug [overflow-wrap:anywhere] hover:text-acc">{l.name}</Link>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-mut desk:hidden">
              {[state ?? label, l.followers > 0 && `${n(l.followers)} ${l.followers === 1 ? "follower" : "followers"}`].filter(Boolean).join(" · ")} {fresh}
            </span>
            {button && <span className="mt-1 block desk:hidden">{button}</span>}
          </span>
        </span>
        <span className="hidden items-center gap-1.5 text-[15px] text-mut desk:flex"><Icon size={17} aria-hidden />{label}</span>
        <span className="hidden tabular-nums desk:block">{n(l.things)}</span>
        <span className="hidden items-center gap-2 tabular-nums desk:flex">{l.followers > 0 ? <Link href={`/make/${l.id}/followers`} className="hover:text-acc">{n(l.followers)}</Link> : <span className="text-mut">–</span>}{fresh}</span>
        <span className="hidden justify-end desk:flex">{button || (state && <span className="text-[14.5px] text-mut">{state}</span>)}</span>
        <MoreMenu label={`More about ${l.name}`} items={[
          { label: "Edit", icon: <PencilSimple size={20} aria-hidden />, onSelect: () => router.push(`/make/${l.id}`) },
          ...(l.path && l.sees === "public" && l.state !== "taken_down" ? [{ label: "Share", icon: <ShareNetwork size={20} aria-hidden />, onSelect: () => setShare(true) }] : []),
          { label: "People", icon: <UsersThree size={20} aria-hidden />, onSelect: () => router.push(`/make/${l.id}?tab=people`) },
          ...(l.followers > 0 ? [{ label: "How it is doing", icon: <ChartLineUp size={20} aria-hidden />, onSelect: () => router.push(`/make/${l.id}/followers`) }] : []),
        ]} />
      </div>
      {open && todo > 0 && (
        <ul aria-label={`To do on ${l.name}`} className="mx-3 mb-3 rounded-[16px] bg-[var(--fill)] px-3 desk:px-4 py-1 desk:ml-[62px] desk:mr-0">
          {l.todo.map((t) => <Do key={t.key} list={l} t={t} />)}
        </ul>
      )}
      {share && l.path && <ShareOwn listId={l.id} name={l.name} path={l.path} onClose={() => setShare(false)} />}
    </li>
  );
}

const YES = "tap-tall min-h-9 rounded-full bg-tint px-4 text-[14.5px] font-semibold text-tk disabled:opacity-50", NO = "tap-tall min-h-9 rounded-full px-3 text-[14.5px] font-medium text-mut hover:text-ink disabled:opacity-50";

/** One thing to answer, with a yes and a no of its own. */
function Do({ list, t }: { list: MadeList; t: ToDo }) {
  const { error, pending, run } = useChange();
  const Icon = t.kind === "idea" ? Lightbulb : t.kind === "said" ? ChatText : t.kind === "closed" ? Warning : t.kind === "twice" ? Copy : Plus;
  const act = (): [yes: string, () => void, no: string, () => void] => {
    switch (t.kind) {
      case "idea": return [t.idea === "add" ? "Add" : t.idea === "off" ? "Take off" : "Use", () => run(() => settleIdea(t.id, true), t.idea === "add" ? "On your list" : t.idea === "off" ? "Off your list" : "The note is on your list"), "No", () => run(() => settleIdea(t.id, false), "Put away")];
      case "said": return ["Used", () => run(() => settleSuggestion(t.id, true), "Thanks sent"), "No", () => run(() => settleSuggestion(t.id, false), "Put away")];
      case "closed": return ["Take off", () => run(() => removeFromOwnList(list.id, t.thing.id), `${t.thing.name} is off this list`), "Keep", () => run(() => looked(list.id, "closed", [t.thing.id]), "It stays on your list")];
      case "twice": return ["Take one off", () => run(() => removeFromOwnList(list.id, t.pair[1]), "One is off this list"), "Keep both", () => run(() => looked(list.id, "twice", t.pair), "Both stay on your list")];
      case "new": return ["Add", () => run(async () => {
        const r = await addToOwnList(list.id, [{ ...t.thing, country: null }]);
        if (r.ok) await looked(list.id, "new", [t.thing.id]).catch(() => null);
        return r;
      }, `${t.thing.name} is on your list`), "No", () => run(() => looked(list.id, "new", [t.thing.id]), "Put away")];
    }
  };
  const [yes, doIt, no, not] = act();
  return (
    <li className="border-b border-line py-2.5 last:border-b-0">
      <div className="flex items-center gap-x-3">
        <Icon size={19} className="shrink-0 text-[var(--todo-ink)]" aria-hidden />
        <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">{t.says}{t.by && <span className="text-[14.5px] text-mut"> · {t.by}</span>}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <button type="button" disabled={pending} aria-label={`${yes}: ${t.says}`} onClick={doIt} className={YES}>{yes}</button>
          <button type="button" disabled={pending} aria-label={`${no}: ${t.says}`} onClick={not} className={NO}>{no}</button>
        </span>
      </div>
      <Wrong text={error} />
    </li>
  );
}
