"use client";

import Link from "next/link";
import { useOptimistic, useState } from "react";
import { ArrowCounterClockwise, CaretDown, ChartBar, CaretRight, Check, Export, UserPlus, UsersThree } from "@phosphor-icons/react";
import { askCheck, askFriends, changeVisual, doTogether, personMay, putBack, removePerson, saveOwnList, setLink, settleIdea } from "@/app/own-list-actions";
import { Suggestions, useChange, useSettings, Wrong } from "@/components/make/edit-list";
import { EveryoneSheet, ForEveryone } from "@/components/make/for-everyone";
import { WhoSees } from "@/components/make/parts";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { Round } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { countWord } from "@/lib/categories";
import { kindLook, seesOf, type CategoryOption, type Heading, type ListChange, type ListIdea, type ListLinks, type ListSuggestion, type OwnList, type Person } from "@/lib/own-lists";
import type { Friend } from "@/lib/profile";
import { sharePath } from "@/lib/share";
import { APP_NAME } from "@/lib/site";

const card = "overflow-hidden rounded-card border border-edge bg-card", head = "mb-1 heading";
const line = "flex min-h-14 w-full items-center gap-3 border-b border-line px-4 text-left last:border-b-0 hover:bg-bg focus-visible:-outline-offset-2 disabled:opacity-50";
const pill = "tap-tall relative min-h-10 rounded-full px-4 text-sm font-semibold disabled:opacity-50";

/** Ideas of others, who sees the list, who helps, and what they changed. */
export function EditPeople({ list, opened, links, ideas, changes, friends, suggested }: { list: OwnList; /** What the pop-up asks when it goes to everyone. */ opened: Opened; links: ListLinks | null; ideas: ListIdea[]; changes: ListChange[]; friends: Friend[]; suggested: ListSuggestion[] }) {
  return (
    <div className="mt-4 grid gap-5">
      <IdeasOfOthers items={ideas} />
      {!list.taken_down && <Seen list={list} opened={opened} />}
      {list.public && <Link href={`/make/${list.id}/followers`} className={`${card} ${line}`}><ChartBar size={20} className="text-mut" aria-hidden /><span className="flex-1 font-medium">How it’s doing</span><span className="text-[15px] text-mut">{list.followers.toLocaleString("en")} {list.followers === 1 ? "follower" : "followers"}</span><CaretRight size={15} className="text-mut" aria-hidden /></Link>}
      {links && !list.taken_down && <Helpers list={list} links={links} friends={friends} />}
      <Changes items={changes} />
      <Suggestions items={suggested} />
    </div>
  );
}

export type Opened = { options: CategoryOption[]; headings: Heading[]; themes: { key: string; name: string }[]; paid: boolean };
/** An older list goes to everyone: the same questions as for a new one, with what it says already. Each answer saves at once. */
function NowPublic({ list, options, headings, themes, paid, onClose }: Opened & { list: OwnList; onClose: () => void }) {
  const s = useSettings(list, options, headings), [pays, setPays] = useOptimistic(paid);
  return (
    <EveryoneSheet sees={s.setup.sees} onSees={(sees) => s.change({ sees })} onClose={() => { s.saveAbout(); onClose(); }}>
      <ForEveryone value={{ ...s.setup, paid: pays }} category={s.option} standard={s.standard} usual={countWord(s.v.category)} themes={themes} onLeave={s.saveAbout}
        onChange={({ paid: to, ...rest }) => { if (to !== undefined) s.run(() => changeVisual(list.id, { paid: to }), null, undefined, () => setPays(to)); else s.change(rest); }} />
      <Wrong text={s.error} />
    </EveryoneSheet>
  );
}

/** Who sees it, with what that means now. */
export function Seen({ list, opened, bare = false }: { list: OwnList; /** Only on a phone: a computer has all of it beside the list. */ opened?: Opened; /** In a card that says what it is already. */ bare?: boolean }) {
  const { error, pending, run } = useChange(), sees = seesOf(list), [asks, setAsks] = useState(false);
  return (
    <div>
      <WhoSees bare={bare} value={sees} disabled={pending} onChange={(to) => run(() => saveOwnList(list.id, { visibility: to }), { private: "Only you see it now", friends: "Your friends can see it now", public: opened ? null : "Everyone can find it now" }[to], () => { if (to === "public" && opened) setAsks(true); })} />
      <p className="mt-2 text-sm text-mut">
        {sees === "private" ? null
          : sees === "friends" ? "Friends find it on your profile."
          : list.review === "approved" ? `Approved by ${APP_NAME}. We check again after a change.`
          : list.review === "declined" ? <>Not approved{list.reason ? <>: <b className="font-semibold text-ink">{list.reason}</b></> : null}. Change it to ask again.</>
          : list.review === "waiting" ? `It shows in Explore. ${APP_NAME} is going to check it.`
          : <>It shows in Explore.{" "}<button type="button" disabled={pending} className="tap-tall relative font-medium text-acc" onClick={() => run(() => askCheck(list.id), "Asked. It is on our list to check")}>Ask for a check</button></>}
      </p>
      <Wrong text={error} />
      {asks && opened && <NowPublic list={list} {...opened} onClose={() => setAsks(false)} />}
    </div>
  );
}

/** People on the list and what each of them may do. Everybody starts with suggesting (Alex, 26 Dec 2026). */
export function Helpers({ list, links, friends, bare = false }: { /** In a card that is there already. */ bare?: boolean; list: OwnList; links: ListLinks; friends: Friend[] }) {
  const { error, pending, run } = useChange();
  const [open, setOpen] = useState<Person | null>(null), [choose, setChoose] = useState(false);
  const code = links.look ?? links.add, left = friends.filter((f) => !links.people.some((p) => p.username === f.username));
  return (
    <section id={bare ? undefined : "share"} aria-label="Who helps" className="scroll-mt-24">
      {!bare && <h2 className={head}>Who helps</h2>}
      <div className={bare ? "border-b border-line" : card}>
        <ul>
          {links.people.map((p) => (
            <li key={p.id} className="border-b border-line"><button type="button" aria-haspopup="dialog" onClick={() => setOpen(p)} className={line}>
              <Round name={p.name} username={p.username ?? undefined} photo={p.photo} size={36} /><span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              <span className="flex shrink-0 items-center gap-1 text-[15px] text-mut">{p.can_add ? "Can change things" : "Can suggest"}<CaretDown size={14} aria-hidden /></span></button></li>
          ))}
        </ul>
        {friends.length > 0 ? <button type="button" aria-haspopup="dialog" disabled={!left.length} onClick={() => setChoose(true)} className={line}><UserPlus size={20} className="text-mut" aria-hidden /><span className="flex-1 font-medium">Choose friends</span><CaretRight size={15} className="text-mut" aria-hidden /></button>
          : <Link href="/friends" className={line}><UserPlus size={20} className="text-mut" aria-hidden /><span className="flex-1 font-medium">Add friends first</span><CaretRight size={15} className="text-mut" aria-hidden /></Link>}
        <button type="button" role="switch" aria-checked={!!code} disabled={pending} onClick={() => run(() => setLink(list.id, "look", !code), code ? "The link is off. Who came in stays" : "The link works")} className={line}>
          <Export size={20} className="shrink-0 text-mut" aria-hidden /><span className="min-w-0 flex-1 py-2"><span className="block font-medium">Invite with a link</span><span className="block text-sm text-mut">{list.together ? "Whoever has it joins you" : "Whoever has it sees this list and can suggest"}</span></span><Switch on={!!code} />
        </button>
        {code && <div className="p-3"><button type="button" onClick={() => sharePath(`/s/${code}`, list.name)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-tabs bg-tint px-4 font-medium text-tk"><Export size={19} aria-hidden />Send this link</button></div>}
      </div>
      <button type="button" role="switch" aria-checked={list.together} disabled={pending} onClick={() => run(() => doTogether(list.id, !list.together), list.together ? "You don\u2019t do it together any more" : "You do this list together now")} className={`flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left disabled:opacity-50 ${bare ? "" : "mt-3 rounded-card border border-edge bg-card"}`}>
        <UsersThree size={22} className="shrink-0 text-mut" aria-hidden /><span className="flex-1 leading-snug"><span className="block font-medium">Do it together</span><span className="block text-sm text-mut">Everyone sees who ticked what, and can change things</span></span><Switch on={list.together} />
      </button>
      <Wrong text={error} />
      {open && <PersonSheet list={list} person={open} onClose={() => setOpen(null)} />}
      {choose && <ChooseFriends list={list} friends={left} onClose={() => setChoose(false)} />}
    </section>
  );
}

function PersonSheet({ list, person: p, onClose }: { list: OwnList; person: Person; onClose: () => void }) {
  const { error, pending, run } = useChange();
  const [may, setMay] = useOptimistic(p.can_add);
  const pick = (change: boolean) => (change === may ? onClose() : run(() => personMay(list.id, p.id, change), null, onClose, () => setMay(change)));
  return (
    <Sheet title={`What may ${p.name} do?`} onClose={onClose}>
      <ul role="radiogroup" aria-label={`What may ${p.name} do?`} className={card}>
        {([[false, "Suggest", "You say yes or no"], [true, "Change things", "Add, take off, notes and the order. You can put it back"]] as const).map(([v, t, l]) => (
          <li key={t} className="border-b border-line last:border-b-0"><button type="button" role="radio" aria-checked={may === v} disabled={pending} onClick={() => pick(v)} className="flex min-h-[64px] w-full items-center gap-3.5 px-4 py-2 text-left hover:bg-bg focus-visible:-outline-offset-2">
            <span className="flex-1"><span className="block font-medium">{t}</span><span className="block text-sm text-mut">{l}</span></span>{may === v && <Check size={20} weight="bold" className="shrink-0 text-tk" aria-hidden />}</button></li>
        ))}
      </ul>
      <Wrong text={error} />
      <button type="button" disabled={pending} onClick={() => run(() => removePerson(list.id, p.id), `${p.name} doesn\u2019t help any more`, onClose)} className="mt-2 min-h-11 w-full font-medium text-bad">Stop sharing with {p.name}</button>
    </Sheet>
  );
}

function ChooseFriends({ list, friends, onClose }: { list: OwnList; friends: Friend[]; onClose: () => void }) {
  const { error, pending, run } = useChange();
  const [on, setOn] = useState<string[]>([]);
  return (
    <Sheet title="Choose friends" onClose={onClose}>
      <ul className={card}>
        {friends.map((f) => {
          const yes = on.includes(f.username);
          return (
            <li key={f.username} className="border-b border-line last:border-b-0"><button type="button" role="checkbox" aria-checked={yes} onClick={() => setOn(yes ? on.filter((u) => u !== f.username) : [...on, f.username])} className={line}>
              <Round name={f.name} username={f.username} photo={f.photo} size={36} /><span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
              <span aria-hidden className={`grid size-[26px] shrink-0 place-items-center rounded-full border-2 ${yes ? "border-acc bg-acc text-bg" : "border-ring"}`}>{yes && <Check size={15} weight="bold" />}</span></button></li>
          );
        })}
      </ul>
      <Wrong text={error} />
      <button type="button" disabled={pending || !on.length} onClick={() => run(() => askFriends(list.id, on), on.length === 1 ? "Your friend hears about it" : "Your friends hear about it", onClose)} className="btn mt-4 min-h-12 w-full disabled:opacity-50">Ask {on.length > 1 ? `${on.length} friends` : "to help"}</button>
    </Sheet>
  );
}

const SAYS = { add: ["Add", "Put it on"], off: ["Take off", "Take it off"], tip: ["A note for", "Use this note"] } as const;

/** What people who see the list came up with. Yes does it at once. */
export function IdeasOfOthers({ items }: { items: ListIdea[] }) {
  const { error, pending, run } = useChange();
  if (!items.length) return null;
  return (
    <section aria-labelledby="ideas-of-others">
      <h2 id="ideas-of-others" className={head}>Ideas for you to answer</h2>
      <ul className={card}>
        {items.map((i) => (
          <li key={i.id} className="border-b border-line px-4 py-3 last:border-b-0">
            <div className="flex items-center gap-3">
              <CategoryTile categoryKey={i.type} look={kindLook(i.type, i.what)} size={36} />
              <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{SAYS[i.kind][0]} {i.name}</span>
                <span className="flex items-center gap-1.5 text-sm text-mut">{i.country && <Flag code={i.country} size={16} />}<span className="truncate">{[i.place, i.who?.name].filter(Boolean).join(" · ")}</span></span></span>
            </div>
            {i.note && <p className="mt-2 rounded-tabs bg-segb px-3 py-2 text-[15px] [overflow-wrap:anywhere]">{i.note}</p>}
            <div className="mt-2.5 flex gap-2">
              <button type="button" disabled={pending} onClick={() => run(() => settleIdea(i.id, true), i.kind === "off" ? `${i.name} is off your list` : i.kind === "add" ? `${i.name} is on your list` : "The note is on your list")} className={`${pill} bg-tint text-tk`}>{SAYS[i.kind][1]}</button>
              <button type="button" disabled={pending} aria-label={`No thanks: ${i.name}`} onClick={() => run(() => settleIdea(i.id, false), "Put away")} className={`${pill} border border-cl`}>No thanks</button>
            </div>
          </li>
        ))}
      </ul>
      <Wrong text={error} />
    </section>
  );
}

const said = (c: ListChange) => {
  const what = c.n > 1 ? `${c.n} things` : c.name ?? "something";
  return `${c.who} ${{ add: `added ${what}`, off: `took off ${what}`, move: "changed the order", note: `wrote a note for ${what}` }[c.action]}`;
};

export function Changes({ items }: { items: ListChange[] }) {
  const { error, pending, run } = useChange();
  if (!items.length) return null;
  return (
    <section aria-labelledby="by-others">
      <h2 id="by-others" className={head}>Changed by others</h2>
      <ul className={card}>
        {items.map((c) => (
          <li key={c.id} className="flex min-h-14 items-center gap-3 border-b border-line py-2 pl-4 pr-2 last:border-b-0">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block font-medium leading-snug">{said(c)}</span><span className="block text-sm text-mut">{c.when}</span></span>
            <button type="button" disabled={pending} aria-label={`Put back: ${said(c)}`} onClick={() => run(() => putBack(c.id), "Put back")} className="flex min-h-11 shrink-0 items-center gap-1 px-2 text-[15px] font-medium text-acc disabled:opacity-50"><ArrowCounterClockwise size={16} aria-hidden />Put back</button>
          </li>
        ))}
      </ul>
      <Wrong text={error} />
    </section>
  );
}
