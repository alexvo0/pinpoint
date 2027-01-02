"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { UserPlus } from "@phosphor-icons/react";
import { setFriend } from "@/app/profile-actions";
import { AddFriend } from "@/components/profile/ask-friend";
import { FriendsSee } from "@/components/profile/friends-see";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { AskList } from "@/lib/data";
import type { FriendState } from "@/lib/profile";
import type { FriendsGet } from "@/lib/who-sees";

/** "2 friends in common" */
export const inCommon = (n: number) => (n > 0 ? `${n} ${n === 1 ? "friend" : "friends"} in common` : null);

const MAIN = "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 font-semibold disabled:opacity-60";
const FILLED = `${MAIN} bg-[var(--b2)] text-white`;
const SOFT = `${MAIN} bg-segb text-ink desk:bg-[var(--c0)]`;

export function useFriend(username: string) {
  const [busy, start] = useTransition();
  const act = (action: "add" | "decline" | "remove", done?: string, then?: () => void) => start(async () => {
    const r: { ok: boolean; state?: string } = await setFriend(username, action).catch((e: unknown) => { unstable_rethrow(e); /* Signed out: on to the sign-in page, and back here. */ return { ok: false }; });
    if (!r.ok) showToast({ title: "That didn't work", line: "Please try again" });
    else { then?.(); if (done) showToast({ title: done }); }
  });
  return { busy, act };
}

/** On someone's profile: ask them, answer them, or stop. */
export function FriendButton({ username, name, photo, state, signedIn, see, lists = [] }: { username: string; name: string; photo: string | null; state: FriendState; signedIn: boolean; /** What your own friends see. */ see: FriendsGet; /** Theirs, to follow as well after signing in. */ lists?: AskList[] }) {
  const { busy, act } = useFriend(username);
  const [sheet, setSheet] = useState(false);
  const line = state === "asks_you" ? `${name} wants to be friends.`
    : state === "asked" ? `${name} hasn't answered yet.` : null;
  return (
    <div className="mt-5 flex flex-col items-center gap-2 text-center desk:mt-3.5 desk:items-start desk:text-left">
      <div className="flex gap-2">
        {(state === "none" || state === "asked") && <AddFriend who={{ username, name, photo }} signedIn={signedIn} state={state} see={see} lists={lists} className={FILLED}><UserPlus size={19} weight="bold" aria-hidden />Add friend</AddFriend>}
        {state === "asks_you" && <>
          <button type="button" disabled={busy} onClick={() => act("add", `You and ${name} are friends`)} className={FILLED}>Yes</button>
          <button type="button" disabled={busy} onClick={() => act("decline")} className={SOFT}>No</button>
        </>}
        {state === "asked" && <button type="button" disabled={busy} onClick={() => act("remove")} className={SOFT}>Take back</button>}
        {state === "friends" && <button type="button" disabled={busy} onClick={() => setSheet(true)} className={SOFT}>Friends</button>}
      </div>
      {line && <p className="max-w-[300px] text-sm text-mut">{line}</p>}
      {state === "asks_you" && <FriendsSee see={see} className="-mt-2" />}
      {sheet && (
        <Sheet title={`You and ${name}`} onClose={() => setSheet(false)}>
          <button type="button" onClick={() => { setSheet(false); act("remove"); }} className="min-h-12 w-full rounded-button border border-edge bg-card font-semibold">Stop being friends</button>
        </Sheet>
      )}
    </div>
  );
}

/** Yes and no beside somebody who asked you. */
export function AnswerButtons({ username, name }: { username: string; name: string }) {
  const { busy, act } = useFriend(username);
  const small = "min-h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold disabled:opacity-60";
  return (
    <span className="flex gap-1.5">
      <button type="button" disabled={busy} aria-label={`Yes, be friends with ${name}`} onClick={() => act("add", `You and ${name} are friends`)} className={`${small} bg-[var(--b2)] text-white`}>Yes</button>
      <button type="button" disabled={busy} aria-label={`No, not with ${name}`} onClick={() => act("decline")} className={`${small} bg-segb`}>No</button>
    </span>
  );
}
