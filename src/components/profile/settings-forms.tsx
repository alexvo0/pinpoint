"use client";

import { Suspense, use, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CaretRight } from "@phosphor-icons/react";
import { saveProfile, setListHidden, setProfileOpen, setShowLists } from "@/app/profile-actions";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import type { ProfileList } from "@/lib/profile";

const failed = () => showToast({ title: "That didn't save", line: "Please try again" });

function HideRow({ list }: { list: ProfileList }) {
  const [shown, setShown] = useOptimistic(!list.hidden);
  const [, start] = useTransition();
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" role="switch" aria-checked={shown}
        onClick={() => start(async () => { setShown(!shown); const r = await setListHidden(list.id, shown).catch(() => ({ ok: false })); if (!r.ok) failed(); })}
        className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left">
        <CategoryTile categoryKey={list.categoryKey} look={list.look} />
        <span className="min-w-0 flex-1 font-medium">{list.name}</span>
        <Switch on={shown} />
      </button>
    </li>
  );
}

export function WhoSees({ page, open, lists }: { /** Everybody opens their profile, not only friends. */ page: boolean; open: boolean; lists: Promise<ProfileList[]> }) {
  const [on, setOn] = useOptimistic(open), [all, setAll] = useOptimistic(page);
  const [, start] = useTransition();
  return (
    <div className="overflow-hidden rounded-card border border-edge bg-card">
      <button type="button" role="switch" aria-checked={all}
        onClick={() => start(async () => { setAll(!all); const r = await setProfileOpen(!all).catch(() => ({ ok: false })); if (!r.ok) failed(); })}
        className="flex min-h-[68px] w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Everyone can find my profile</span>
          {!all && <span className="block text-sm text-mut">Now only friends open it</span>}
        </span>
        <Switch on={all} />
      </button>
      {all && <button type="button" role="switch" aria-checked={on}
        onClick={() => start(async () => { setOn(!on); const r = await setShowLists(!on).catch(() => ({ ok: false })); if (!r.ok) failed(); })}
        className="flex min-h-[68px] w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Everyone sees all my lists</span>
          {!on && <span className="block text-sm text-mut">Now only friends do</span>}
        </span>
        <Switch on={on} />
      </button>}
      <Suspense fallback={<div className="min-h-14" role="status" aria-label="Loading" />}><HiddenLists lists={lists} /></Suspense>
    </div>
  );
}

function HiddenLists({ lists: coming }: { lists: Promise<ProfileList[]> }) {
  const lists = use(coming), hidden = lists.filter((l) => l.hidden).length;
  const [sheet, setSheet] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setSheet(true)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
        <span className="flex-1 font-medium">Hidden lists</span>
        <span className="text-mut">{hidden || "None"}</span>
        <CaretRight size={16} className="text-mut" aria-hidden />
      </button>
      {sheet && (
        <Sheet title="Your lists" sub="Nobody else sees a list that is off" onClose={() => setSheet(false)}>
          {lists.length
            ? <ul className="overflow-hidden rounded-card border border-edge bg-card">{lists.map((l) => <HideRow key={l.id} list={l} />)}</ul>
            : <p className="px-1 pb-4 text-mut">You don&rsquo;t follow a list yet.</p>}
        </Sheet>
      )}
    </>
  );
}

export function AboutYou({ name, username, bio, onSaved }: { name: string; username: string; bio: string; /** On the profile itself: closes the panel, and the page goes along to another username. */ onSaved?: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({ name, username, bio });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = v.name !== name || v.username !== username || v.bio !== bio;
  const field = "mt-1 min-h-11 w-full rounded-tabs border border-cl bg-bg px-3 text-base";
  return (
    <form className="space-y-3.5 rounded-card border border-edge bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const moves = !!onSaved && v.username.trim() !== username;
          const r = await saveProfile({ ...v, moves }).catch(() => ({ ok: false, error: undefined }));
          if (r.ok) {
            onSaved?.();
            if (moves) { router.replace(`/u/${v.username.trim()}`); router.refresh(); }
            showToast({ title: "Saved" });
          } else setError(r.error ?? "That didn't save. Please try again.");
        });
      }}>
      <label className="block text-sm text-mut">Name
        <input className={`${field} text-ink`} value={v.name} maxLength={60} required autoComplete="name" onChange={(e) => setV({ ...v, name: e.target.value })} />
      </label>
      <label className="block text-sm text-mut">Username
        <input className={`${field} text-ink`} value={v.username} maxLength={30} required autoCapitalize="none" autoComplete="off" spellCheck={false}
          onChange={(e) => setV({ ...v, username: e.target.value.toLowerCase() })} />
        {v.username !== username && <span className="mt-1 block">Old links to your profile keep working</span>}
      </label>
      <label className="block text-sm text-mut">A line about you
        <input className={`${field} text-ink`} value={v.bio} maxLength={160} onChange={(e) => setV({ ...v, bio: e.target.value })} />
      </label>
      {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
      <button disabled={!changed || pending} className="btn w-full disabled:opacity-50">Save</button>
    </form>
  );
}
