"use client";

import { useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Check, UserPlus } from "@phosphor-icons/react";
import { setFriend, takeInvite } from "@/app/profile-actions";
import { AskRow } from "@/components/follow-ask";
import { CategoryTile } from "@/components/icon";
import { SavePanel } from "@/components/open/open-ticking";
import { Panel } from "@/components/panel";
import { FriendsSee } from "@/components/profile/friends-see";
import { Round } from "@/components/profile/round";
import { showToast } from "@/components/toast";
import type { AskList } from "@/lib/data";
import { askLater, takeAsk } from "@/lib/ask-later";
import { inApp } from "@/lib/open-ticks";
import type { FriendState } from "@/lib/profile";
import type { FriendsGet } from "@/lib/who-sees";

export type Who = { username: string; name: string; photo: string | null };
type Asked = { state: FriendState; /** They follow nothing yet, so the first minutes come next. */ isNew: boolean };

/** "Add friend", also without an account: then it asks to sign in, and the request goes out by itself afterwards (Alex, 30 Dec 2026). `at`: the page it stands on. */
function useAsk({ who, code, signedIn, at }: { who: Who; code?: string; signedIn: boolean; at: string }) {
  const box = useRef<HTMLDialogElement>(null), [busy, start] = useTransition(), [asked, setAsked] = useState<Asked | null>(null);
  const send = (then: (a: Asked) => void) => start(async () => {
    const r: { ok: boolean; state?: string; isNew?: boolean } = await (code ? takeInvite(code) : setFriend(who.username, "add")).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
    if (r.ok) then({ state: r.state as FriendState, isNew: !!r.isNew }); else showToast({ title: "That didn\u2019t work", line: "Please try again" });
  });
  const back = useRef(() => {});
  useLayoutEffect(() => { back.current = () => send(setAsked); });
  // Before SavePanel reads the address: opened in Safari out of another app, where they tapped it already.
  useLayoutEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get("add") !== "1") return;
    if (!signedIn) { if (url.searchParams.get("go") === "1" && !inApp(navigator.userAgent)) askLater(at); return; }
    url.searchParams.delete("add");
    window.history.replaceState(null, "", url);
    if (takeAsk(at)) back.current();
  }, [signedIn, at]);
  const tap = (then: (a: Asked) => void) => {
    if (signedIn) return send(then);
    askLater(at);
    box.current?.showModal();
  };
  const panel = !signedIn && <SavePanel ref={box} title={`Be friends with ${who.name}`} line="You see each other&rsquo;s lists and ticks." kept="" faces={[]} next={() => `${at}?add=1`} />;
  return { busy, asked, setAsked, tap, panel };
}

/** After asking: up to three of their lists to follow as well. */
function AfterAsk({ who, asked, lists, see, onDone }: { who: Who; see: FriendsGet; asked: Asked; lists: AskList[]; onDone: (followed: boolean) => void }) {
  const [on, setOn] = useState<string[]>([]);
  return (
    <>
      <div className="text-center">
        <span className="flex justify-center"><span className="relative flex"><Round {...who} size={84} />
          <span aria-hidden className="absolute -bottom-1 -right-1 grid size-8 place-items-center rounded-full bg-done text-white ring-4 ring-bg"><Check size={16} weight="bold" /></span></span></span>
        <h1 className="mt-4 font-display text-[32px] font-bold leading-[1.06] tracking-[-0.03em] [overflow-wrap:anywhere]">{asked.state === "friends" ? `You and ${who.name} are friends` : `You asked ${who.name}`}</h1>
        {lists.length > 0 && <p className="mt-2 text-mut">Follow one of their lists too?</p>}
      </div>
      {lists.length > 0 && <ul className="card mt-6 px-4">{lists.map((l) => <AskRow key={l.id} list={l} on={on.includes(l.id)} onDone={() => setOn((o) => [...o, l.id])} />)}</ul>}
      <div className="mt-auto pt-6"><FriendsSee see={see} className="mb-3 text-center" /><button type="button" onClick={() => onDone(on.length > 0)} className="btn w-full">Done</button></div>
    </>
  );
}
const useDone = () => {
  const router = useRouter();
  return (asked: Asked) => (followed: boolean) => router.push(asked.isNew && !followed ? "/start" : "/");
};

/** On somebody's profile. Signed in there is nothing after it: their lists stand right below. */
export function AddFriend({ who, signedIn, state, lists, see, className, children }: { who: Who; see: FriendsGet; signedIn: boolean; /** Once asked only the panel after it is left. */ state: FriendState; lists: AskList[]; className: string; children: ReactNode }) {
  const { busy, asked, setAsked, tap, panel } = useAsk({ who, signedIn, at: `/u/${who.username}` }), done = useDone();
  return (
    <>
      {state === "none" && <button type="button" disabled={busy} onClick={() => tap(() => {})} className={className}>{children}</button>}
      {panel}
      {asked && <Panel shown aria-label={`You asked ${who.name}`} onClose={() => setAsked(null)}><div className="flex flex-col px-5 pb-6 pt-6"><AfterAsk who={who} asked={asked} lists={lists} see={see} onDone={done(asked)} /></div></Panel>}
    </>
  );
}

/** The page of an invitation: who sent it, a few of their lists and one button. Nothing happens before the tap. */
export function Invitation({ who, code, signedIn, state, lists, see }: { who: Who; /** What your own friends see. */ see: FriendsGet; code: string; signedIn: boolean; state: FriendState; lists: AskList[] }) {
  const { busy, asked, setAsked, tap, panel } = useAsk({ who, code, signedIn, at: `/i/${code}` }), done = useDone();
  const now = asked ?? (state === "asked" ? { state, isNew: false } : null);
  return (
    <div className="flex min-h-[calc(100dvh-190px)] flex-col desk:min-h-0">
      {now ? <AfterAsk who={who} asked={now} lists={lists} see={see} onDone={done(now)} /> : (
        <>
          <div className="text-center">
            <span className="flex justify-center"><span className="z-1 flex rounded-full ring-4 ring-bg"><Round {...who} size={92} /></span>
              <span aria-hidden className="-ml-5 grid size-[92px] place-items-center rounded-full border-2 border-dashed border-ring text-mut"><UserPlus size={32} /></span></span>
            <h1 className="mt-5 font-display text-[32px] font-bold leading-[1.06] tracking-[-0.03em] [overflow-wrap:anywhere]">Be friends with {who.name}</h1>
            {signedIn ? <FriendsSee see={see} className="mt-2" /> : <p className="mt-2 text-mut">You see each other&rsquo;s lists and ticks.</p>}
          </div>
          {lists.length > 0 && <ul className="card mt-8" aria-label={`Lists of ${who.name}`}>{lists.map((l) => (
            <li key={l.id} className="flex min-h-[64px] items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
              <CategoryTile categoryKey={l.categoryKey} look={l.look} /><p className="min-w-0 flex-1 leading-snug"><span className="line-clamp-2 font-medium">{l.name}</span><span className="text-sm text-mut">{l.count}</span></p>
            </li>
          ))}</ul>}
          <div className="mt-auto pt-8"><button type="button" disabled={busy} onClick={() => tap(setAsked)} className="btn w-full disabled:opacity-60">{state === "asks_you" ? "Say yes" : "Add friend"}</button></div>
        </>
      )}
      {panel}
    </div>
  );
}
