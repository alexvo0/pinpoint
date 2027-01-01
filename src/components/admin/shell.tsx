"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, ClockCounterClockwise, Cube, Heartbeat, ListBullets, SquaresFour, Tray } from "@phosphor-icons/react";
import { undoEdit, undoEdits } from "@/app/admin/actions";
import { TimeTaps } from "@/components/going";
import type { Result } from "@/lib/admin-types";

const NAV = [
  { href: "/admin", label: "To review", Icon: Tray },
  { href: "/admin/health", label: "Health", Icon: Heartbeat },
  { href: "/admin/lists", label: "Lists", Icon: ListBullets },
  { href: "/admin/things", label: "Things", Icon: Cube },
  { href: "/admin/categories", label: "Categories", Icon: SquaresFour },
  { href: "/admin/history", label: "History", Icon: ClockCounterClockwise },
];

type Toast = { text: string; bad?: boolean; undo?: { edit: string | null; edits?: string[]; suggestion?: string } };
type Act = (run: () => Promise<Result>, done: string, opts?: { suggestion?: string; noUndo?: boolean; then?: (edit: string | null) => void }) => void;
const Ctx = createContext<{ act: Act; pending: boolean }>({ act: () => {}, pending: false });
const Waiting = createContext<(n: number) => void>(() => {});
/** Runs an edit, says what happened and offers undo. */
export const useAct = () => useContext(Ctx);

/** To review has the whole queue already, so it says itself how much waits. */
export function SetWaiting({ n }: { n: number }) {
  const set = useContext(Waiting);
  useEffect(() => set(n), [set, n]);
  return null;
}

export function AdminShell({ appName, drawn, off, children }: { appName: string; /** Another object each time the server draws this, which it does after every edit. */ drawn: object; /** Parts of Health that need a look. */ off: number; children: React.ReactNode }) {
  const path = usePathname();
  const [waiting, setWaiting] = useState(0);
  // Any other page asks for the number once it stands there, and again after an edit. Not at once: it takes the whole
  // queue, and after an edit people often go straight to To review, which would ask all of it a second time.
  const review = path === "/admin", onReview = useRef(review);
  useEffect(() => { onReview.current = review; }, [review]);
  useEffect(() => {
    const stop = new AbortController();
    const later = setTimeout(() => {
      if (onReview.current) return;
      fetch("/admin/waiting", { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then((r: { n: number } | null) => { if (r) setWaiting(r.n); }).catch(() => {});
    }, 5000);
    return () => { clearTimeout(later); stop.abort(); };
  }, [drawn]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: Toast) => {
    setToast(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 8000);
  }, []);
  const act = useCallback<Act>((run, done, opts) => start(async () => {
    const r = await run().catch((): Result => ({ ok: false, error: "No connection. Try again." }));
    if (!r.ok) return say({ text: r.error, bad: true });
    const undo = !opts?.noUndo && (r.edit || r.edits || opts?.suggestion) ? { edit: r.edit, edits: r.edits, suggestion: opts?.suggestion } : undefined;
    say({ text: r.edit || r.edits || opts?.suggestion || opts?.noUndo ? (r.note ? `${done}. ${r.note}` : done) : "Nothing changed", undo });
    opts?.then?.(r.edit);
  }), [say]);
  const undo = (u: NonNullable<Toast["undo"]>) => start(async () => {
    const r = await (u.edits ? undoEdits(u.edits) : undoEdit(u.edit, u.suggestion));
    say(r.ok ? { text: "Undone" } : { text: r.error, bad: true });
  });

  return (
    <Ctx value={{ act, pending }}>
      <TimeTaps />
      <div className="flex-1 desk:grid desk:grid-cols-[232px_minmax(0,1fr)]">
        <header className="sticky top-0 z-20 border-b border-cl bg-bg desk:h-dvh desk:border-b-0 desk:border-r">
          <nav aria-label="Back-end" className="flex gap-1 overflow-x-auto px-2 py-2 [scrollbar-width:none] desk:h-full desk:flex-col desk:px-3.5 desk:py-6">
            <span className="hidden px-3 pb-4 font-display text-[22px] font-semibold lowercase tracking-[-0.03em] desk:block">
              {appName}<span className="ml-1.5 font-sans text-sm font-medium normal-case tracking-normal text-mut">back-end</span>
            </span>
            {NAV.map(({ href, label, Icon }) => {
              const on = href === "/admin" ? path === href || path.startsWith("/admin/drafts/") : path.startsWith(href);
              return (
                <Link key={href} href={href} aria-current={on ? "page" : undefined}
                  className={`flex min-h-11 shrink-0 items-center gap-2.5 rounded-tabs px-3 font-medium ${on ? "bg-segb text-ink" : "text-mut hover:text-ink"}`}>
                  <Icon size={21} aria-hidden />{label}
                  {href === "/admin" && waiting > 0 && <span className="rounded-full bg-tint px-2 text-sm font-semibold text-tk desk:ml-auto">{waiting}</span>}
                  {href === "/admin/health" && off > 0 && <span className="rounded-full bg-[var(--cycling-tint)] px-2 text-sm font-semibold text-[var(--cycling-deep)] desk:ml-auto">{off}</span>}
                </Link>
              );
            })}
            <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-tabs px-3 font-medium text-mut hover:text-ink desk:mt-auto">
              <ArrowLeft size={21} aria-hidden />The app
            </Link>
          </nav>
        </header>
        <main aria-busy={pending} className="w-full max-w-[1240px] px-4 pb-28 pt-5 desk:px-8 desk:pt-8"><Waiting value={setWaiting}>{children}</Waiting></main>
      </div>
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-6 z-30 flex justify-center">
        {toast && (
          <div className={`pointer-events-auto flex min-h-12 items-center gap-2 rounded-tabs py-1.5 pl-4 pr-2 font-medium ${toast.bad ? "bg-[var(--motor-tint)] text-[var(--motor-deep)]" : "bg-ink text-bg"}`}>
            <span className="py-1 pr-2">{toast.text}</span>
            {toast.undo && <button type="button" disabled={pending} onClick={() => undo(toast.undo!)} className="min-h-9 rounded-tile px-3 font-semibold underline">Undo</button>}
          </div>
        )}
      </div>
    </Ctx>
  );
}
