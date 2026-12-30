"use client";

import { Suspense, use, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CaretRight, Check, EyeSlash } from "@phosphor-icons/react";
import { saveProfile, setListHidden, setWhoSees } from "@/app/profile-actions";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import { ROW } from "@/components/settings-row-style";
import type { HideList } from "@/lib/profile";
import { afterChoice, FRIENDS_SEE, GET_NAME, OTHERS_SEE, type FriendsGet, type OthersGet } from "@/lib/who-sees";

const failed = () => showToast({ title: "That didn't save", line: "Please try again" });

function HideRow({ list }: { list: HideList }) {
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

type Sees = { friends: FriendsGet; others: OthersGet };
/** One of the two rows of "Who sees what": what friends see, or everybody else. Friends never see less than everybody, so a choice that takes the other one along says so. */
export function WhoSees({ who, now }: { who: "friends" | "others"; now: Sees }) {
  const [sees, setSees] = useOptimistic(now);
  const [, start] = useTransition();
  const choose = (k: FriendsGet | OthersGet) => start(async () => {
    const chosen = { [who]: k } as Partial<Sees>;
    setSees(afterChoice(sees, chosen));
    const r = await setWhoSees(chosen).catch(() => ({ ok: false }));
    if (!r.ok) failed();
  });
  const line = (k: FriendsGet | OthersGet) => {
    if (who === "others") return k === "nothing" ? "Nobody finds you by name" : k === "counts" && sees.friends === "pins" ? "Then your friends see them too" : null;
    return k === "ticks" ? "What you ticked, with your stars" : k === "counts" ? "How many, not which" : sees.others === "counts" ? "Then everyone else too" : "What you put on top of your profile";
  };
  return (
    <div role="radiogroup" aria-label={who === "friends" ? "Friends see" : "Everyone else sees"} className="overflow-hidden rounded-card border border-edge bg-card">
      {(who === "friends" ? FRIENDS_SEE : OTHERS_SEE).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={sees[who] === k} onClick={() => choose(k)}
          className="flex min-h-[62px] w-full items-center gap-3 border-b border-line px-4 py-2 text-left leading-snug last:border-b-0">
          <span className="min-w-0 flex-1"><span className="block font-medium">{GET_NAME[k]}</span>{line(k) && <span className="block text-sm text-mut">{line(k)}</span>}</span>
          {sees[who] === k && <Check size={19} weight="bold" className="text-acc" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

/** The row of the lists you hide. They wait to be counted, so the row comes after the rest. */
export function HiddenLists({ lists: coming }: { lists: Promise<HideList[]> }) {
  return <Suspense fallback={<HiddenRow />}><Hidden lists={coming} /></Suspense>;
}
const HiddenRow = ({ now, onOpen }: { now?: string; onOpen?: () => void }) => (
  <button type="button" aria-haspopup="dialog" disabled={!onOpen} onClick={onOpen} className={ROW}>
    <EyeSlash size={22} weight="duotone" className="text-mut" aria-hidden />
    <span className="flex-1 font-medium">Hidden lists</span>
    <span className="text-[15px] text-mut">{now}</span>
    <CaretRight size={16} className="text-mut" aria-hidden />
  </button>
);
function Hidden({ lists: coming }: { lists: Promise<HideList[]> }) {
  const lists = use(coming), hidden = lists.filter((l) => l.hidden).length;
  const [sheet, setSheet] = useState(false);
  return (
    <>
      <HiddenRow now={hidden ? String(hidden) : "None"} onOpen={() => setSheet(true)} />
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
