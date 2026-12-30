"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { Check, X } from "@phosphor-icons/react";
import { FollowSheet } from "@/components/follow-sheet";
import { peekList } from "@/app/peek-actions";
import { showToast } from "@/components/toast";
import { followList } from "@/components/way-sheet";
import { Panel } from "@/components/panel";
import type { FollowChoices } from "@/lib/list-parts";
import { hueVars, listLook, type ListLook } from "@/lib/categories";

type Look = Awaited<ReturnType<typeof peekList>>;

/** A row of Explore on a phone: a tap opens a panel with the map and a few names, so you keep your place in Explore. */
export function Peek({ listId, slug, name, sub, categoryKey, look, tile, signedIn, className, children }: {
  listId: string; slug: string; name: string; sub: string | null; categoryKey: string | null; look: ListLook; tile: ReactNode; signedIn: boolean; className: string; children: ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [inside, setInside] = useState<Look | "failed">(null);
  const [followed, setFollowed] = useState(false);
  const [ask, setAsk] = useState<FollowChoices | null>(null);
  const [pending, start] = useTransition();
  const c = hueVars(listLook(categoryKey, look).hue);
  const show = () => {
    setOpen(true);
    if (!inside || inside === "failed") {
      setInside(null);
      peekList(slug).then((r) => setInside(r ?? "failed"), () => setInside("failed"));
    }
  };
  const done = () => { setFollowed(true); showToast({ title: `You follow ${name}` }); setOpen(false); };
  const follow = () => start(async () => {
    const r = await followList(listId, null, path).catch(() => ({ ok: false, ask: undefined, stopped: false }));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    else if (r.ask) { setOpen(false); setAsk(r.ask); }
    else if (!r.stopped) done();
  });
  const got = inside === "failed" ? null : inside;
  return (
    <>
      <Link href={`/l/${slug}`} prefetch={false} className={className} aria-haspopup="dialog"
        onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); show(); }}>{children}</Link>
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} onSaved={done} />}
      {open && (
        <Panel shown aria-label={name} onClose={() => setOpen(false)} style={{ "--ph": c.mid } as CSSProperties}>
          <div className="px-5 pb-5 pt-2 desk:pt-5">
            <div className="flex items-start gap-3">
              {tile}
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="font-display text-[22px] font-semibold leading-[1.1] tracking-[-0.03em] text-balance [overflow-wrap:anywhere]">{name}</h2>
                {sub && <p className="mt-0.5 text-sm text-mut">{sub}</p>}
              </div>
              <button type="button" aria-label="Close" onClick={(e) => e.currentTarget.closest("dialog")?.close()}
                className="-mr-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut"><X size={20} aria-hidden /></button>
            </div>
            <div className="mt-3 min-h-[212px]" aria-busy={!inside}>
              {!inside && <div className="h-[212px] animate-pulse rounded-card bg-card/60" role="status" aria-label="Loading" />}
              {inside === "failed" && <p role="alert" className="text-mut">This didn&rsquo;t load. Open the list, or try again.</p>}
              {got && (
                <>
                  {got.map && <div className="h-[158px] overflow-hidden rounded-card border border-edge bg-[var(--sea)]">{got.map}</div>}
                  <p className={`leading-snug ${got.map ? "mt-2.5" : ""}`}>
                    <span className="font-medium">{got.names.join(", ")}</span>
                    {got.more > 0 && <span className="text-mut"> and {got.more.toLocaleString("en")} more</span>}
                  </p>
                </>
              )}
            </div>
            <div className="mt-3 flex gap-2.5">
              {signedIn ? (
                <button type="button" disabled={pending || followed} onClick={follow}
                  className={`inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-button text-[17px] font-semibold ${followed ? "bg-tint text-tk" : "btn"}`}>
                  {followed && <Check size={18} weight="bold" aria-hidden />}{followed ? "Following" : "Follow"}</button>
              ) : <Link href={`/login?next=${encodeURIComponent(path)}`} className="btn inline-flex min-h-12 flex-1 items-center justify-center">Sign in to follow</Link>}
              <Link href={`/l/${slug}`} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-button border border-edge bg-card text-[17px] font-semibold">Open the list</Link>
            </div>
          </div>
        </Panel>
      )}
    </>
  );
}
