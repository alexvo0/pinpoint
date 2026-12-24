"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Clock, WarningCircle } from "@phosphor-icons/react";
import { sayMoved } from "@/components/log-button";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { isInstalled } from "@/lib/install";
import { logDate } from "@/lib/log-lines";
import { flush, setMe, setOnNews, settle, takeBack, tryAgain, useAllWaiting, type Sent, type Waiting as Log } from "@/lib/waiting";

export const sayWaiting = () => showToast({ title: "Saved on this device", line: "Sends itself once you\u2019re online" });

const KEPT = "kept", BOX = "mine-1", HOUR = 3_600_000;

/** Fetches what public/offline.html offers to log, a few times a day or after new logs. Signed out: everything goes. */
async function keepThings(me: string | null, changed: boolean) {
  if (!("caches" in window)) return;
  try {
    if (!me) { localStorage.removeItem(KEPT); await caches.delete(BOX); return; }
    const had = JSON.parse(localStorage.getItem(KEPT) ?? "null") as { user: string; at: number } | null;
    if (had?.user === me && Date.now() - had.at < (changed ? HOUR / 6 : 6 * HOUR)) return;
    if (had && had.user !== me) await caches.delete(BOX);
    const r = await fetch("/kept", { cache: "no-store" });
    if (!r.ok || !r.headers.get("content-type")?.includes("json")) return;
    await (await caches.open(BOX)).put("/kept", r);
    localStorage.setItem(KEPT, JSON.stringify({ user: me, at: Date.now() }));
  } catch { /* the page without a connection does without, or with what it had */ }
}

/** Sends the logs that wait on this device, and shows how many there are. On every page, for whoever is signed in. */
export function Waiting({ me }: { me: string | null }) {
  const router = useRouter(), path = usePathname();
  const logs = useAllWaiting();
  const [open, setOpen] = useState(false), [signIn, setSignIn] = useState(false);
  const [loading, start] = useTransition();

  const tellSent = useCallback((sent: Sent[]) => {
    const saved = sent.flatMap((s) => (s.answer.state === "saved" ? [{ w: s.w, ...s.answer }] : []));
    if (sent.some((s) => s.answer.state === "kept")) showToast({ title: "It was saved already", line: "Take it off on its own page" });
    if (!saved.length) return;
    const done = saved.find((s) => s.finished), one = saved.length === 1 ? saved[0] : null;
    const title = one ? `${one.w.name} is saved` : `${saved.length} logs are saved`;
    if (done) {
      const list = done.moved.find((l) => l.slug === done.finished);
      showToast({ title, line: `You finished ${list?.name ?? "a list"}`, action: { label: "Show", run: () => router.push(`/l/${done.finished}?finished=1&lit=${done.w.entity}`) } });
    } else if (one) sayMoved(title, one.moved); else showToast({ title });
  }, [router]);

  useEffect(() => {
    setMe(me);
    setOnNews((n) => {
      setSignIn(n.signIn);
      if (!n.sent.length) return;
      start(() => router.refresh());
      tellSent(n.sent);
      void keepThings(me, true);
    });
    void flush();
    const t = setTimeout(() => { if (navigator.onLine) void keepThings(me, false); }, me ? 4000 : 0);
    const go = () => { if (document.visibilityState === "visible") void flush(); };
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", go);
    return () => { clearTimeout(t); window.removeEventListener("online", go); document.removeEventListener("visibilitychange", go); };
  }, [me, router, tellSent]);
  // The new page is in, with these logs on it.
  useEffect(() => { if (!loading) settle(); }, [loading]);

  // A browser may clear what a site keeps when nobody opens it for a while. From the home screen it can promise not to.
  const some = logs.length > 0;
  useEffect(() => { if (some && isInstalled()) navigator.storage?.persist?.().catch(() => {}); }, [some]);

  if (!some) return null;
  const refused = logs.filter((w) => w.refused).length, waits = logs.length - refused;
  const Icon = refused ? WarningCircle : Clock;
  return (
    <>
      <button type="button" data-waiting aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="glass fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+76px)] left-4 z-20 inline-flex min-h-11 items-center gap-2 rounded-full pl-3 pr-4 text-[15px] font-medium desk:bottom-6 desk:left-6">
        <Icon size={20} weight="bold" className={refused ? "text-[var(--motor-deep)]" : "text-acc"} aria-hidden />
        {refused ? `${refused} not saved` : `${waits} waiting to send`}
      </button>
      {open && (
        <Sheet title={refused ? "Not everything is saved" : waits === 1 ? "One log is waiting" : `${waits} logs are waiting`} onClose={() => setOpen(false)}>
          <p className="px-1 pb-3 text-[15px] text-mut">
            {signIn ? "You were signed out. Sign in again and they send themselves." : waits ? "They are safe on this device. Open the app when you\u2019re online and they send themselves." : "These can\u2019t be saved as they are."}
          </p>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">{logs.map((w) => <Row key={w.key} w={w} />)}</ul>
          {signIn
            ? <Link href={`/login?next=${encodeURIComponent(path)}`} className="btn mt-4 flex min-h-12 items-center justify-center">Sign in</Link>
            : waits > 0 && <button type="button" onClick={() => { setOpen(false); if (navigator.onLine) void flush(); else showToast({ title: "Still no connection", line: "Your logs stay on this device" }); }} className="btn mt-4 min-h-12 w-full">Send now</button>}
        </Sheet>
      )}
    </>
  );
}

function Row({ w }: { w: Log }) {
  const l = w.log;
  const date = l?.year ? logDate({ year: l.year, month: l.month ?? null, day: l.day ?? null }) : null;
  const more = [l?.status === "wishlisted" ? "For later" : null, date, l?.note].filter(Boolean).join(" · ");
  return (
    <li className="flex min-h-14 items-center gap-2 border-b border-line py-2 pl-4 pr-1.5 last:border-b-0">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{w.name}</span>
        {(w.refused || more) && <span className={`block text-sm ${w.refused ? "text-[var(--motor-deep)]" : "truncate text-mut"}`}>{w.refused ?? more}</span>}
      </span>
      {w.refused && <button type="button" onClick={() => tryAgain(w)} className="min-h-11 shrink-0 px-2 text-[15px] font-medium text-acc">Try again</button>}
      <button type="button" aria-label={`Remove ${w.name}`} onClick={() => takeBack(w)} className="min-h-11 shrink-0 px-2.5 text-[15px] font-medium text-mut">Remove</button>
    </li>
  );
}
