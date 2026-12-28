"use client";

import { useOptimistic, useState } from "react";
import Link from "next/link";
import { changeMaker } from "@/app/own-list-actions";
import { useChange, Wrong } from "@/components/make/edit-list";
import { Need } from "@/components/make/visual";
import { Switch } from "@/components/switch";
import { VISUAL, type MakerProfile } from "@/lib/own-lists";

const card = "overflow-hidden rounded-card border border-edge bg-card";

/** Your profile as others see it when you make lists for them: what it needs, on or off, and where else they find you. */
export function MakerSettings({ maker }: { maker: MakerProfile }) {
  const { error, pending, run } = useChange();
  const [on, setOn] = useOptimistic(maker.on);
  const [v, setV] = useState({ instagram: maker.instagram ?? "", website: maker.website ?? "" });
  const ready = maker.face && maker.bio && maker.lists >= 2 && maker.public;
  const changed = v.instagram !== (maker.instagram ?? "") || v.website !== (maker.website ?? "");
  const field = "mt-1 min-h-11 w-full rounded-tabs border border-cl bg-bg px-3 text-base text-ink";
  return (
    <div className="grid gap-3">
      <div className={card}>
        <button type="button" role="switch" aria-checked={on} disabled={pending || (!on && !ready)} onClick={() => run(() => changeMaker({ on: !on }), null, undefined, () => setOn(!on))} className="flex min-h-[68px] w-full items-center gap-3 px-4 py-2.5 text-left disabled:opacity-60">
          <span className="min-w-0 flex-1"><span className="block font-medium">Show my lists with large covers</span><span className="block text-sm text-mut">For the link in your bio</span></span><Switch on={on} />
        </button>
        {on && ready && <Link href={`/u/${maker.username}?look=1`} className="flex min-h-12 items-center border-t border-line px-4 font-medium text-acc">Look at it</Link>}
      </div>
      {!ready && <ul className={card} aria-label="What it needs">
        <Need ok={maker.face} title="A profile photo" />
        <Need ok={maker.bio} title="One line about you" />
        <Need ok={maker.lists >= 2} title={`Two public ${VISUAL.toLowerCase()}s`} line={maker.lists < 2 ? `${2 - maker.lists} to go` : null} go={{ word: "Lists", to: `/u/${maker.username}` }} />
        {!maker.public && <Need ok={false} title="A profile others can see" />}
      </ul>}
      <form className={`${card} grid gap-3.5 p-4`} onSubmit={(e) => { e.preventDefault(); run(() => changeMaker(v), "Saved", (m) => setV({ instagram: m.instagram ?? "", website: m.website ?? "" })); }}>
        <label className="block text-sm text-mut">Instagram, if you want<input className={field} value={v.instagram} maxLength={200} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setV({ ...v, instagram: e.target.value })} /></label>
        <label className="block text-sm text-mut">Website, if you want<input className={field} value={v.website} maxLength={300} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setV({ ...v, website: e.target.value })} /></label>
        <Wrong text={error} />
        {changed && <button type="submit" disabled={pending} className="btn w-full disabled:opacity-50">Save</button>}
      </form>
    </div>
  );
}
