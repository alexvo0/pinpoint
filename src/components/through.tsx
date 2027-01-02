"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CaretRight, Check, Export, LinkSimple, PencilSimple, X } from "@phosphor-icons/react";
import { explained, untickOnList, whyTicked, type Through } from "@/app/actions";
import { Panel } from "@/components/panel";
import { CategoryTile } from "@/components/icon";
import type { Via } from "@/lib/data";
import { sharePath } from "@/lib/share";
import { useHref } from "@/components/list-controls";

/** The mark of ticks that come from another log, on the teal lines: a link. */
export function ThroughMark({ onTeal }: { onTeal?: boolean }) {
  return (
    <span className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-tick text-thr-ink ${onTeal ? "bg-card" : "bg-thr"}`}>
      <LinkSimple size={16} weight="bold" aria-hidden />
    </span>
  );
}

/** The box of a tick that comes from another log. Drawn, because a dashed CSS border has uneven gaps on a box this small. */
export function LinkedBox() {
  return (
    <span className="relative inline-flex size-[26px] items-center justify-center text-acc">
      <svg viewBox="0 0 26 26" className="absolute inset-0 fill-rg" aria-hidden>
        <rect x="1" y="1" width="24" height="24" rx="8" pathLength={120} stroke="currentColor" strokeWidth="2" strokeDasharray="6 4" />
      </svg>
      <Check size={16} weight="bold" className="relative" aria-hidden />
    </span>
  );
}

/** Before that box: the log behind it. Tapping explains. */
export function WhyButton({ name, via, onClick }: { name: string; via: Via | null; onClick: () => void }) {
  const more = via && via.n > 1 ? via.n - 1 : 0;
  return (
    <button type="button" aria-haspopup="dialog" onClick={onClick}
      aria-label={`${name} is ticked through ${via ? via.name + (more ? ` and ${more} more` : "") : "something else you logged"}. Why?`}
      className="group -my-2 flex min-h-11 min-w-0 max-w-[48%] shrink-0 items-center text-xs font-medium text-thr-ink">
      <span className="flex h-7 min-w-0 items-center gap-1 rounded-full border border-thr-ink/40 px-2 transition-colors group-hover:bg-thr">
        <LinkSimple size={14} weight="bold" className="shrink-0" aria-hidden />
        {via && <span className="truncate">{via.name}</span>}
        {more > 0 && <span className="shrink-0 font-normal tabular-nums">+{more.toLocaleString("en")}</span>}
      </span>
    </button>
  );
}

/** "Why is Amsterdam ticked?": the logs behind it, then untick it on this list or add your own log. */
export function ThroughSheet({ entityId, name, listId, drove = false, onOwn, onClose }: { /** While adding: ticks it here instead of on its page. */ onOwn?: () => void; entityId: string; name: string; listId?: string; /** Spotted, because they drove it. */ drove?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const path = usePathname();
  const [why, setWhy] = useState<Through | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (drove) return;
    let on = true;
    whyTicked(entityId).then((r) => { if (on) setWhy(r); }, () => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [entityId, drove]);

  const untick = () => start(async () => {
    setFailed(false);
    const res = await untickOnList(listId!, entityId, path).catch(() => ({ ok: false }));
    if (res.ok) onClose(); else setFailed(true);
  });

  return (
    <Panel shown ref={ref} aria-labelledby={`why-${entityId}`} onClose={onClose}>
      <div className="p-5 pt-2 desk:pt-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`why-${entityId}`} className="pt-2 font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">Why is {name} ticked?</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} /></button>
        </div>
        <p className="mt-1 text-mut">{drove ? "You drove it, so you have seen it too." : "Because of what you logged:"}</p>
        {drove ? null : why ? (
          <ul className="mt-3 overflow-hidden rounded-card bg-card">
            {why.items.map((t) => (
              <li key={t.id} className="border-b border-line last:border-b-0">
                <Link href={`/e/${t.id}/${t.slug}`} className="flex min-h-14 items-center gap-3 px-3 py-2">
                  <CategoryTile categoryKey={t.type} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium">{t.name}</span>
                    {t.year && <span className="block text-sm text-mut">{t.year}</span>}
                  </span>
                  <CaretRight size={15} weight="bold" className="shrink-0 text-mut" aria-hidden />
                </Link>
              </li>
            ))}
            {why.n > why.items.length && <li className="px-3 py-3 text-sm text-mut">And {(why.n - why.items.length).toLocaleString("en")} more</li>}
          </ul>
        ) : !failed && <div className="mt-3 h-14 animate-pulse rounded-card bg-bg" aria-label="Loading" />}
        <p className="mt-3 text-sm text-mut">
          {drove ? "Unticking works on this list only. You still drove it." : listId ? "Unticking works on this list only. Your logs stay." : "You can untick it on a list. Your logs stay."}
        </p>
        {failed && <p role="alert" className="mt-2 text-sm text-[var(--motor-deep)]">That didn&rsquo;t work. Please try again.</p>}
        <div className="mt-4 flex gap-2.5">
          {listId && (
            <button type="button" onClick={untick} disabled={pending} className="min-h-12 flex-1 rounded-button bg-rg font-semibold disabled:opacity-60">Untick</button>
          )}
          <button type="button" onClick={() => { ref.current?.close(); if (onOwn && !drove) onOwn(); else router.push(`/e/${entityId}?log=1`); }} className="btn min-h-12 flex-1">{drove ? "See my log" : "Add my own log"}</button>
        </div>
      </div>
    </Panel>
  );
}

/** Shows a line until the visit ends, and remembers that it was really on screen. */
export function useOnce(show: boolean, subject: "list" | "entity" | "share", id: string) {
  // Kept from the first render, so a refresh after a tick doesn't take the line away while you read it.
  const [visible] = useState(show);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    // Home also renders the computer half on a phone, hidden: that doesn't count as seen.
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { io.disconnect(); void explained(subject, id).catch(() => {}); }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [visible, subject, id]);
  return { visible, ref };
}

export const LINE = "flex min-h-14 items-center gap-3 rounded-card bg-thr py-2.5 pl-3.5 text-thr-ink";

/** Above a list you just started following: some things were ticked already. Only the first time. */
export function ListThroughLine({ listId, count, show }: { listId: string; count: number; show: boolean }) {
  const { visible, ref } = useOnce(show, "list", listId);
  const href = useHref();
  if (!visible || !count) return null;
  return (
    <div ref={ref} className={`mt-4 ${LINE}`}>
      <ThroughMark onTeal />
      <p className="min-w-0 flex-1"><b className="block font-semibold">{count.toLocaleString("en")} already ticked</b><span className="text-sm">Through other things you logged</span></p>
      <Link replace scroll={false} href={href({ filter: "through", all: null })} className="flex min-h-11 items-center px-4 font-semibold">Show</Link>
    </div>
  );
}

/** On a list you just opened up to everyone: share it, and give it notes and photos (Alex, 2 Jan 2027). Only the first time. */
export function ShareLine({ listId, name, path, things, show }: { listId: string; name: string; path: string; /** There is something on it to write about. */ things: boolean; show: boolean }) {
  const { visible, ref } = useOnce(show, "share", listId);
  if (!visible) return null;
  return (
    <div ref={ref} className="mt-4 max-w-xl rounded-card border border-edge bg-card p-4">
      <p className="flex items-center gap-2 font-semibold"><Check size={18} weight="bold" className="shrink-0 text-acc" aria-hidden />Everyone can find it now</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => sharePath(path, name)} className="btn flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full!"><Export size={17} weight="bold" aria-hidden />Share</button>
        {things && <Link href={`/make/${listId}`} className="flex min-h-11 flex-[1.5] items-center justify-center gap-2 rounded-full bg-tint px-3 font-semibold text-tk"><PencilSimple size={17} weight="bold" aria-hidden />Notes and photos</Link>}
      </div>
    </div>
  );
}

/** On the page of a thing that is ticked through another log. Only the first time. */
export function EntityThroughLine({ entityId, name, via, show }: { entityId: string; name: string; via: { name: string; n: number } | null; show: boolean }) {
  const { visible, ref } = useOnce(show, "entity", entityId);
  const [open, setOpen] = useState(false);
  if (!visible || !via) return null;
  return (
    <div ref={ref} className={`mt-6 ${LINE}`}>
      <ThroughMark onTeal />
      <p className="min-w-0 flex-1"><b className="block font-semibold">Already ticked</b><span className="line-clamp-2 text-sm">Through {via.name}{via.n > 1 ? ` and ${via.n - 1} more` : ""}</span></p>
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 px-4 font-semibold">Why?</button>
      {open && <ThroughSheet entityId={entityId} name={name} onClose={() => setOpen(false)} />}
    </div>
  );
}
