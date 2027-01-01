"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CaretRight, MagnifyingGlass, UserPlus, X } from "@phosphor-icons/react";
import { AnswerButtons, inCommon, useFriend } from "@/components/profile/friend-button";
import { Round } from "@/components/profile/round";
import { sharePath } from "@/lib/share";
import { APP_NAME } from "@/lib/site";
import type { Known } from "@/lib/profile";

const look = (q: string): Promise<Known[] | null> =>
  fetch("/friends/find", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q }) }).then((r) => (r.ok ? r.json() as Promise<Known[]> : null)).catch(() => null);

/** On top of Friends: everybody with an open profile, by name. While something is typed the rest of the page makes room. */
export function FindFriends({ children }: { children: ReactNode }) {
  const [q, setQ] = useState(""), [got, setGot] = useState<{ q: string; people: Known[] | null } | null>(null);
  const find = q.trim().replace(/^@/, ""), field = useRef<HTMLInputElement>(null);
  // One search at a time: a half word that is on its way keeps the database busy, also when nobody waits for it any more.
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!find) return;
    let gone = false;
    const wait = setTimeout(async () => {
      await Promise.race([turn.current, new Promise((r) => setTimeout(r, 4000))]);
      if (gone) return;
      const asked = turn.current = look(find), people = await asked as Known[] | null;
      if (!gone) setGot({ q: find, people });
    }, 200);
    return () => { gone = true; clearTimeout(wait); };
  }, [find]);
  return (
    <>
      <div className="mt-4 flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill pl-3.5 pr-1.5 text-mut focus-within:outline-2 focus-within:outline-acc">
        <MagnifyingGlass size={20} aria-hidden className="shrink-0" />
        <input ref={field} type="search" aria-label="Search people by name" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
          className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
        {q && <button type="button" aria-label="Clear" onClick={() => { setQ(""); field.current?.focus(); }} className="inline-flex size-10 shrink-0 items-center justify-center"><X size={18} aria-hidden /></button>}
      </div>
      {!find ? children : (
        <div aria-live="polite" className={`mt-3 ${got && got.q !== find ? "opacity-60" : ""}`}>
          {!got ? null : !got.people ? <p className="px-1 py-3 text-mut">That didn&rsquo;t load. Try again.</p>
            : !got.people.length ? <p className="px-1 py-3 text-mut">Nobody found</p>
            : <ul className="card">{got.people.map((p) => <KnownRow key={p.username} p={p} />)}</ul>}
        </div>
      )}
    </>
  );
}

/** Somebody you can ask straight away. */
export function KnownRow({ p }: { p: Known }) {
  const { busy, act } = useFriend(p.username), [asked, setAsked] = useState(false), state = asked && p.state === "none" ? "asked" : p.state;
  return (
    <li className="flex items-center border-b border-line pr-3 last:border-b-0">
      <Link href={`/u/${p.username}`} className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3.5 px-4 py-2 focus-visible:-outline-offset-2">
        <Round name={p.name} username={p.username} photo={p.photo} size={42} />
        <span className="min-w-0 flex-1 leading-snug"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-sm text-mut">{inCommon(p.common) ?? p.username}</span></span>
        {state === "friends" && <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />}
      </Link>
      {state === "asks_you" ? <AnswerButtons username={p.username} name={p.name} /> : state !== "friends" && (
        <button type="button" disabled={busy || state === "asked"} aria-label={state === "asked" ? `You asked ${p.name}` : `Ask ${p.name} to be friends`} onClick={() => act("add", undefined, () => setAsked(true))}
          className={`tap-tall relative min-h-10 shrink-0 rounded-full px-4 text-[15px] font-semibold ${state === "asked" ? "bg-segb text-mut" : "bg-done text-white"} ${busy ? "opacity-60" : ""}`}>{state === "asked" ? "Asked" : "Add"}</button>
      )}
    </li>
  );
}

/** A link of its own, that asks whoever opens it to be your friend. It also works with a closed profile. */
export function InviteRow({ code }: { code: string }) {
  return (
    <div className="card mt-3">
      <button type="button" onClick={() => void sharePath(`/i/${code}`, `Be friends on ${APP_NAME}`, "You still say yes first")} className="flex min-h-[64px] w-full items-center gap-3.5 px-4 py-2 text-left focus-visible:-outline-offset-2">
        <span aria-hidden className="grid size-[42px] shrink-0 place-items-center rounded-full bg-tint text-tk"><UserPlus size={21} /></span>
        <span className="flex-1 font-medium">Invite a friend</span><CaretRight size={16} className="text-mut" aria-hidden />
      </button>
    </div>
  );
}
