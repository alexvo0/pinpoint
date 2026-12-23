"use client";

import { useOptimistic, useState, useTransition } from "react";
import { CaretRight } from "@phosphor-icons/react";
import { saveProfile, setListHidden, setShowLists } from "@/app/profile-actions";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { ProfileList } from "@/lib/profile";

const failed = () => showToast({ title: "That didn't save", line: "Please try again" });

function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors ${on ? "bg-[var(--b2)]" : "bg-ring"}`}>
      <span className={`absolute left-[3px] top-[3px] size-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
    </span>
  );
}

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

export function WhoSees({ open, lists }: { open: boolean; lists: ProfileList[] }) {
  const [on, setOn] = useOptimistic(open);
  const [, start] = useTransition();
  const [sheet, setSheet] = useState(false);
  const hidden = lists.filter((l) => l.hidden).length;
  return (
    <div className="overflow-hidden rounded-card border border-cl bg-card">
      <button type="button" role="switch" aria-checked={on}
        onClick={() => start(async () => { setOn(!on); const r = await setShowLists(!on).catch(() => ({ ok: false })); if (!r.ok) failed(); })}
        className="flex min-h-[68px] w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Everyone sees all my lists</span>
          <span className="block text-sm text-mut">{on ? "Your pins, counts and every list you follow" : "Now only your pins and counts. Friends always see your lists"}</span>
        </span>
        <Switch on={on} />
      </button>
      <button type="button" onClick={() => setSheet(true)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
        <span className="flex-1 font-medium">Hidden lists</span>
        <span className="text-mut">{hidden || "None"}</span>
        <CaretRight size={16} className="text-mut" aria-hidden />
      </button>
      {sheet && (
        <Sheet title="Your lists" sub="Turn a list off and nobody else sees it, friends included" onClose={() => setSheet(false)}>
          {lists.length
            ? <ul className="overflow-hidden rounded-card border border-cl bg-card">{lists.map((l) => <HideRow key={l.id} list={l} />)}</ul>
            : <p className="px-1 pb-4 text-mut">You don&rsquo;t follow a list yet.</p>}
        </Sheet>
      )}
    </div>
  );
}

export function AboutYou({ name, username, bio }: { name: string; username: string; bio: string }) {
  const [v, setV] = useState({ name, username, bio });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = v.name !== name || v.username !== username || v.bio !== bio;
  const field = "mt-1 min-h-11 w-full rounded-tabs border border-cl bg-bg px-3 text-base";
  return (
    <form className="space-y-3.5 rounded-card border border-cl bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveProfile(v).catch(() => ({ ok: false, error: undefined }));
          if (r.ok) showToast({ title: "Saved" }); else setError(r.error ?? "That didn't save. Please try again.");
        });
      }}>
      <label className="block text-sm text-mut">Name
        <input className={`${field} text-ink`} value={v.name} maxLength={60} required autoComplete="name" onChange={(e) => setV({ ...v, name: e.target.value })} />
      </label>
      <label className="block text-sm text-mut">Username
        <input className={`${field} text-ink`} value={v.username} maxLength={30} required autoCapitalize="none" autoComplete="off" spellCheck={false}
          onChange={(e) => setV({ ...v, username: e.target.value.toLowerCase() })} />
        <span className="mt-1 block">Links to your profile change with it</span>
      </label>
      <label className="block text-sm text-mut">A line about you
        <input className={`${field} text-ink`} value={v.bio} maxLength={160} onChange={(e) => setV({ ...v, bio: e.target.value })} />
      </label>
      {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
      <button disabled={!changed || pending} className="btn w-full disabled:opacity-50">Save</button>
    </form>
  );
}
