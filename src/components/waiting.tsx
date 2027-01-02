"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { WarningCircle } from "@phosphor-icons/react";
import { Noted, NoticePill } from "@/components/noted";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { isInstalled } from "@/lib/install";
import { forgetHome } from "@/lib/last-home";
import { keepDraft } from "@/lib/list-draft";
import { logDate } from "@/lib/log-lines";
import { drawSoon, settleFinished, flush, setMe, setOnNews, setOnTick, settle, takeBack, tryAgain, useAllWaiting, type Sent, type Waiting as Log } from "@/lib/waiting";
import type { BadgeNews } from "@/app/details/badge/route";
import { finishedHref, finishedName, FinishedNow } from "@/components/finished";
import type { Finished } from "@/lib/finished";
import { forgetPages } from "@/lib/last-page";
import { forgetOpened } from "@/lib/opened";
import { forgetSide } from "@/lib/side";

const KEPT = "kept", BOX = "mine-1", HOUR = 3_600_000;

/** Fetches what public/offline.html offers to log, a few times a day or after new logs. Signed out: everything goes. */
async function keepThings(me: string | null, changed: boolean) {
  if (!me) { forgetHome(); forgetPages(); forgetOpened(); forgetSide(); keepDraft(null); }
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

/** Sends the logs that wait on this device, and says so when one can't be saved. On every page, for whoever is signed in. */
export function Waiting({ me }: { me: string | null }) {
  const router = useRouter(), path = usePathname();
  const logs = useAllWaiting();
  const [open, setOpen] = useState(false), [signIn, setSignIn] = useState(false);
  const [loading, start] = useTransition();
  /** The pop-up of a list they finished a moment ago. */
  const [finished, setFinished] = useState<Finished | null>(null);
  // Several ticks in a row draw the page again once or twice, not once each: what arrives meanwhile waits for the next time.
  const drawing = useRef(false), more = useRef(false);
  const draw = useCallback(() => {
    if (drawing.current) { more.current = true; return; }
    drawing.current = true;
    start(() => router.refresh());
  }, [router]);

  const tellSent = useCallback((sent: Sent[]) => {
    if (sent.some((s) => s.answer.state === "kept")) showToast({ title: "It was saved already", line: "Take it off on its own page" });
    // What arrives does so without a word, as it looked like any other tick all along. Only a finished list is news.
    if (sent.some((s) => s.answer.state === "saved")) settleFinished();
  }, []);

  useEffect(() => {
    setMe(me);
    setOnNews((n) => {
      setSignIn(n.signIn);
      if (n.sent.length || n.ticked) draw();
      if (!n.sent.length) return;
      tellSent(n.sent);
      void keepThings(me, true);
    });
    void flush();
    const t = setTimeout(() => { if (navigator.onLine) void keepThings(me, false); }, me ? 4000 : 0);
    const go = () => { if (document.visibilityState === "visible") void flush(); };
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", go);
    return () => { clearTimeout(t); window.removeEventListener("online", go); document.removeEventListener("visibilitychange", go); };
  }, [me, draw, tellSent]);
  // After a tick: a list that is finished now says so, once, and else one more of the Grand Slams shows in its badge.
  useEffect(() => {
    let last = 0;
    const go = (href: string) => { for (const d of document.querySelectorAll("dialog[open]")) (d as HTMLDialogElement).close(); router.push(href); };
    const tell = (all: Finished[], entity: string | null) => {
      const fresh = all.filter((f) => !f.again), f = fresh[0] ?? all[0], name = finishedName(f), href = finishedHref(f);
      if (fresh.length > 1) return showToast({ title: `${fresh.length} lists finished`, line: fresh.map(finishedName).join(", "), stay: 6000, ...(path !== "/" && { action: { label: "Show", run: () => go("/") } }) });
      const badge = { done: f.total, total: f.total, categoryKey: f.category, look: f, year: f.year };
      // The winner of this year on top of all the others: a word is enough.
      if (!fresh.length) return showToast({ above: "Up to date again", title: f.year ? `${name}, ${f.year}` : name, badge });
      // On the list itself the pop-up; anywhere else you stay where you are.
      if (path === href && !document.querySelector("dialog:modal")) return setFinished(f);
      showToast({ above: "Finished", title: name, badge, stay: 6000, action: { label: "Show", run: () => { go(`${href}${entity ? `?lit=${entity}` : ""}`); setFinished(f); } } });
    };
    setOnTick(async (entity) => {
      const mine = ++last;
      const r = await fetch(`/details/badge${entity ? `?e=${entity}` : ""}`, { method: "POST", cache: "no-store" }).then((r) => (r.ok ? r.json() as Promise<BadgeNews> : null), () => null);
      // The page was drawn before this was written down: once more, for the years on its badge.
      if (r?.finished.length) { drawSoon(); return tell(r.finished, entity); }
      const b = r?.moved;
      // Full and not new: they took the last one off and put it back.
      // Nor while a list asks to be followed: one thing at a time.
      if (!b || mine !== last || b.done >= b.total || path === `/l/${b.slug}` || document.querySelector("[data-follow-ask]")) return;
      showToast({ title: b.name, line: `${b.done} of ${b.total}`, badge: { done: b.done, total: b.total, categoryKey: b.category, look: { icon: b.icon, hue: b.hue } }, action: { label: "Show", run: () => router.push(`/l/${b.slug}`) } });
    });
    return () => setOnTick(() => {});
  }, [path, router]);
  // The new page is in, with these logs on it.
  useEffect(() => {
    if (loading) return;
    drawing.current = false;
    if (more.current) { more.current = false; draw(); } else settle();
  }, [loading, draw]);

  // A browser may clear what a site keeps when nobody opens it for a while. From the home screen it can promise not to.
  const some = logs.length > 0;
  useEffect(() => { if (some && isInstalled()) navigator.storage?.persist?.().catch(() => {}); }, [some]);

  // Quiet while they wait. Only what needs the person shows: something that can't be saved, or that they were signed out.
  const refused = logs.filter((w) => w.refused), ask = signIn && some;
  const popUp = finished && <FinishedNow key={`${finished.id} ${finished.partId}`} finished={finished} onClose={() => setFinished(null)} />;
  if (!refused.length && !ask) return <>{path === "/" ? <Noted /> : null}{popUp}</>;
  const list = ask ? logs : refused;
  return (
    <>
      {popUp}
      <NoticePill icon={WarningCircle} bad={!ask} onClick={() => setOpen(true)}>{ask ? `Sign in to save ${list.length}` : `${list.length} not saved`}</NoticePill>
      {open && (
        <Sheet title={ask ? "You were signed out" : list.length === 1 ? "One log isn\u2019t saved" : `${list.length} logs aren\u2019t saved`} onClose={() => setOpen(false)}>
          <p className="px-1 pb-3 text-[15px] text-mut">{ask ? "Sign in again and these are saved by themselves." : list.length === 1 ? "It can\u2019t be saved as it is." : "They can\u2019t be saved as they are."}</p>
          <ul className="overflow-hidden rounded-card border border-edge bg-card">{list.map((w) => <Row key={w.key} w={w} />)}</ul>
          {ask && <Link href={`/login?next=${encodeURIComponent(path)}`} className="btn mt-4 flex min-h-12 items-center justify-center">Sign in</Link>}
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
