"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { unstable_rethrow } from "next/navigation";
import { DotsThree, Export, MapTrifold } from "@phosphor-icons/react";
import { saveOpen } from "@/app/start-actions";
import { AT_BOTTOM, BAR, OVER_TABS } from "@/components/open/bar";
import { EmailBox, EmailCode, useEmailCode } from "@/components/open/email-code";
import { Panel } from "@/components/panel";
import { PrivacyLinks } from "@/components/privacy-links";
import { Bar, Count } from "@/components/progress";
import { FinishedPanel } from "@/components/finished";
import { SuggestEdit } from "@/components/suggest-edit";
import { CategoryIcon } from "@/components/icon";
import { hueVars, listLook, type Hue, type IconName, type ListLook } from "@/lib/categories";
import { device } from "@/lib/install";
import { clearTicks, flipTick, inApp, OpenTicks, packTicks, readTicks, sayInPart, useInPart, useOpenTicks, wayOut } from "@/lib/open-ticks";
import { copyLink, sharePath } from "@/lib/share";
import { askList } from "@/lib/shelf/from-browser";
import { createClient } from "@/lib/supabase/client";
import type { TotalRule } from "@/lib/total";

/** What the page needs to know of the list, for somebody without an account. */
export type OpenInfo = { /** Closed, so only in the total once it is ticked. */ shut: string[]; /** Of its badge. */ face: { categoryKey: string | null; look: ListLook }; id: string; name: string; path: string; /** The secret link they came in through. */ code: string | null; total: number; things: string[]; /** Ticked before they came here, for who has an account already. */ done: string[]; /** They only have to join. */ signedIn: boolean; /** "visited" */ word: string; /** "visits" */ track: string; /** They join a list that people do together. */ together?: boolean; /** One of ours: the usual page, where the bar comes with the first tick. */ ours?: { /** This part of it is followed, not all of it. */ part: string | null; /** Its things, on the page of a part: only those count there. */ only: string[] | null; /** The page of a part too long to send along: the database says which ticks are in it. */ ask: { part: number | null; fact: string | null; /** Mostly in files, see askList(). */ filed: boolean } | null; /** The total shows. */ goal: boolean } };

const MapOpen = createContext<{ open: boolean; flip: () => void }>({ open: false, flip: () => {} });
const never = () => () => {};
/** Which browser this is never changes; the server doesn't know it. */
const useInApp = () => useSyncExternalStore(never, () => inApp(navigator.userAgent), () => false);

/** Around the page of a list somebody came to see. Without an account (`list`) its boxes tick on this device. */
export function OpenTicking({ list, children }: { list: OpenInfo | null; children: ReactNode }) {
  const on = useOpenTicks(list?.id ?? ""), app = useInApp(), [open, setOpen] = useState(false);
  const ask = list?.ours?.ask, key = list && partKeyOf(list), inPart = useInPart(key ?? null);
  useEffect(() => {
    const open = ask && list ? on.filter((id) => !inPart.has(id)).slice(0, 500) : [];
    if (!ask || !list || !key || !open.length) return;
    let gone = false;
    void askList(ask.filed, "my_list_page", { p_list_id: Number(list.id), p_part: ask.part, p_filter: "all", p_sort: "az", p_limit: 500, p_offset: 0, p_only: open.map(Number), ...(ask.fact && { p_fact: ask.fact }) })
      .then((data) => { if (data && !gone) sayInPart(key, open, new Set((data as { rows: { id: string | number }[] }).rows.map((r) => String(r.id)))); }, () => {});
    return () => { gone = true; };
  }, [ask, list, key, on, inPart]);
  // Only the address comes along when they open the page in Safari.
  useEffect(() => {
    if (!list || !app) return;
    const url = new URL(location.href), t = packTicks(on);
    if ((url.searchParams.get("t") ?? "") === t) return;
    if (t) url.searchParams.set("t", t); else url.searchParams.delete("t");
    window.history.replaceState(null, "", url);
  }, [list, app, on]);
  const page = <MapOpen.Provider value={{ open, flip: () => setOpen(!open) }}>{children}</MapOpen.Provider>;
  return list ? <OpenTicks.Provider value={{ on, flip: (id) => { if (key) sayInPart(key, [id], new Set([id])); flipTick(list.id, id); } }}>{page}<OpenFinished list={list} on={on} /></OpenTicks.Provider> : page;
}

/** Counts for its maker that somebody opened the list, and that they ticked something: once a day per device, only numbers. */
export function CountOpen({ id }: { id: string }) {
  const on = useOpenTicks(id), ticked = on.length > 0;
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    for (const what of ticked ? ["opened", "ticked"] : ["opened"]) {
      try {
        if (localStorage.getItem(`${what}:${id}`) === today) continue;
        localStorage.setItem(`${what}:${id}`, today);
      } catch { return; }
      void createClient().rpc("note_open", { p_list: Number(id), p_ticked: what === "ticked" }).then(() => {}, () => {});
    }
  }, [id, ticked]);
  return null;
}

const PILL = "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-cl bg-card px-4 text-[15px] font-semibold";
/** On a photo. */
const DARK = "border-transparent! bg-black/45! text-white backdrop-blur";
export function MapPill({ dark = false }: { dark?: boolean }) {
  const { open, flip } = useContext(MapOpen);
  return <button type="button" aria-expanded={open} onClick={flip} className={`${PILL} ${dark ? DARK : ""} ${open ? (dark ? "border-white!" : "border-ink!") : ""}`}><MapTrifold size={18} aria-hidden />Map</button>;
}
export function MapBox({ children }: { children: ReactNode }) { return useContext(MapOpen).open ? <div className="mb-3">{children}</div> : null; }

export const ShareButton = ({ path, name, dark = false }: { path: string; name: string; dark?: boolean }) => <button type="button" onClick={() => void sharePath(path, name)} className={`${PILL} ${dark ? DARK : ""}`}><Export size={18} aria-hidden />Share</button>;

export function ReportLink({ id }: { id: string }) {
  const box = useRef<HTMLDialogElement>(null);
  return <><button type="button" onClick={() => box.current?.showModal()} className="inline-flex min-h-11 items-center px-3">Report</button><SuggestEdit ref={box} listId={id} signedIn={false} report /></>;
}

const doneOf = (list: OpenInfo, on: string[]) => list.done.length + on.filter((id) => list.things.includes(id) && !list.done.includes(id)).length;
/** What is closed is only in the total for who has been there. */
const totalOf = (list: OpenInfo, on: string[]) => list.total + list.shut.filter((id) => (on.includes(id) || list.done.includes(id)) && (!list.ours?.only || list.ours.only.includes(id))).length;
/** The last tick, without an account: the badge, and the button that keeps it (Alex, 30 Dec 2026). */
function OpenFinished({ list, on }: { list: OpenInfo; on: string[] }) {
  const ours = useOurs(list), n = list.ours ? ours : doneOf(list, on), total = totalOf(list, on), was = useRef(n), [open, setOpen] = useState(false);
  useEffect(() => {
    // One more than a moment ago: not when the page opens with all of them ticked before.
    if (n === was.current + 1 && n >= total && total > 1 && (!list.ours || list.ours.goal) && !list.id.startsWith("preview-")) setOpen(true);
    was.current = n;
  }, [n, total, list]);
  return open ? <FinishedPanel name={list.name} line={`All ${total.toLocaleString("en")}`} badge={{ ...list.face, pieces: total }} onClose={() => setOpen(false)}><SaveBar list={list} look="join" /></FinishedPanel> : null;
}
/** How far they are: a large number and a bar. */
export function CountLine({ done, total, word, children }: { done: number; total: number; word: string; children?: ReactNode }) {
  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <p role="status" className="text-lg text-mut"><b className="font-display text-[44px] font-semibold leading-none tracking-[-0.03em] text-ink desk:text-[60px]">{done.toLocaleString("en")}</b> of {total.toLocaleString("en")} {word}</p>{children}
      </div>
      <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-rg"><div className="h-full rounded-full bg-done transition-[width]" style={{ width: `${total ? Math.min(100, (done / total) * 100) : 0}%` }} /></div>
    </>
  );
}
export function OpenCount({ list, children }: { list: OpenInfo; children?: ReactNode }) {
  const on = useOpenTicks(list.id);
  return <CountLine done={doneOf(list, on)} total={totalOf(list, on)} word={list.word}>{children}</CountLine>;
}

/** "2 of 6 visited", beside the button of a visual list. */
export const SmallCount = ({ done, total, word }: { done: number; total: number; word: string }) => <p role="status" className="min-w-0 flex-1 truncate text-[15px] text-mut"><b className="font-display text-xl font-semibold text-ink">{done.toLocaleString("en")}</b> of {total.toLocaleString("en")} {word}</p>;
export function OpenSmall({ list }: { list: OpenInfo }) {
  const on = useOpenTicks(list.id);
  return <SmallCount done={doneOf(list, on)} total={totalOf(list, on)} word={list.word} />;
}
/** Stays at the bottom of a visual list: how far you are, and the one button. */
export const GlassBar = ({ count, tabs, children }: { count: ReactNode; /** The tabs of the app stand below it. */ tabs: boolean; children: ReactNode }) => (
  <div className={`glass fixed inset-x-3 z-30 mx-auto flex min-h-15 max-w-md items-center gap-3 rounded-full py-1.5 pl-5 pr-1.5 ${tabs ? `${OVER_TABS} desk:bottom-6` : AT_BOTTOM}`}>{count}{children}</div>
);

const partKeyOf = (list: OpenInfo) => (list.ours?.ask ? [list.id, list.ours.ask.part, list.ours.ask.fact].join("|") : null);
/** How many they ticked on one of our lists, or on the part of it that is open. */
function useOurs(list: OpenInfo): number {
  const on = useOpenTicks(list.id), inPart = useInPart(partKeyOf(list)), only = list.ours?.only;
  return (list.ours?.ask ? on.filter((id) => inPart.get(id)) : only ? on.filter((id) => only.includes(id)) : on).length;
}
/** The count of one of our lists, which moves with what somebody ticks without an account. */
export function OursCount({ list, rule, categoryKey, word }: { list: OpenInfo; rule: TotalRule; categoryKey: string | null; word: string | null }) {
  const on = useOpenTicks(list.id), n = useOurs(list);
  return <Count done={n} total={totalOf(list, on)} rule={rule} categoryKey={categoryKey} word={word} />;
}
export function OursLine({ list }: { list: OpenInfo }) { const on = useOpenTicks(list.id), n = useOurs(list); return <Bar done={n} total={totalOf(list, on)} />; }
/** After the first tick on one of our lists: how many, and the one button that keeps them. */
export function OursBar({ list }: { list: OpenInfo }) {
  const on = useOpenTicks(list.id), n = useOurs(list);
  if (!n) return null;
  return (
    <GlassBar tabs count={list.ours?.goal ? <SmallCount done={n} total={totalOf(list, on)} word={list.word} />
      : <p role="status" className="min-w-0 flex-1 truncate text-[15px] text-mut"><b className="font-display text-xl font-semibold text-ink">{n.toLocaleString("en")}</b> {list.word}</p>}>
      <SaveBar list={list} look="small" />
    </GlassBar>
  );
}

const H2 = "font-display text-[28px] font-semibold leading-[1.08] tracking-[-0.03em]";
/** Where they come back to: the same page, which then saves by itself. */
const back = (path: string, ids: string[]) => `${path}?${new URLSearchParams({ save: "1", ...(ids.length && { t: packTicks(ids.slice(0, 500)) }) })}`;

/** A few other sorts of lists, as on the page to sign in. */
const OTHERS: [IconName, Hue][] = [["ForkKnife", "food"], ["MicrophoneStage", "film"], ["Globe", "travel"], ["Tree", "nature"], ["SoccerBall", "football"], ["Mountains", "cycling"]];
/** One of their lists in the pop-up: its icon, and how much they ticked on its corner. */
export type Face = { face: OpenInfo["face"]; n: number };
/** Their list (or lists) with what they ticked, among others that fade away: there is more than this one (Alex, 30 Dec 2026). Without a word. */
function Among({ faces }: { faces: Face[] }) {
  const mine = faces.slice(0, 5).map((f) => ({ ...listLook(f.face.categoryKey, f.face.look), n: f.n }));
  const others = OTHERS.filter(([icon, hue]) => !mine.some((m) => m.icon === icon || m.hue === hue)).map(([icon, hue]) => ({ icon, hue, n: 0 }));
  // The first of theirs in the middle, the next beside it, others on what is left.
  const [middle, left, right, farLeft, farRight] = [...mine, ...others];
  const round = (l: typeof middle | undefined, size: number, big = false) => l && (
    <span className="relative inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size, background: hueVars(l.hue).tint, color: hueVars(l.hue).deep }}>
      <CategoryIcon name={l.icon} size={Math.round(size * 0.48)} />
      {l.n > 0 && <span className={`absolute flex items-center justify-center rounded-full bg-done font-semibold text-white ring-card ${big ? "-bottom-1 -right-1 h-7 min-w-7 px-1.5 text-sm ring-[3px]" : "-bottom-0.5 -right-0.5 h-5.5 min-w-5.5 px-1 text-xs ring-2"}`}>{l.n.toLocaleString("en")}</span>}
    </span>
  );
  return (
    <div aria-hidden className="-mx-5 mb-4 flex items-center justify-center gap-4 overflow-hidden pb-2 pt-3" style={{ maskImage: "linear-gradient(90deg, transparent, #000 24%, #000 76%, transparent)" }}>
      {round(farLeft, 50)}{round(left, 60)}{round(middle, 86, true)}{round(right, 60)}{round(farRight, 50)}
    </div>
  );
}

/**
 * The one pop-up that asks to sign in to keep something: what they have among other icons, a title, one line and Google.
 * `next` is where they come back to, which then saves by itself. `?go=1` in the address starts Google at once, for who tapped it inside another app.
 */
export function SavePanel({ ref: box, title, line, faces, next, kept = "Your ticks come along.", around = false }: { ref: RefObject<HTMLDialogElement | null>; title: string; line: string; faces: Face[]; next: () => string; /** What comes along when they have to open another browser by hand. */ kept?: string; /** Offer Explore without an account. What they ticked stays on this device. */ around?: boolean }) {
  const app = useInApp(), mail = useEmailCode(next), [state, setState] = useState<"idle" | "busy" | "failed" | /** This app keeps them in: how to get out by hand. */ "steps">("idle");
  const google = async () => {
    setState("busy");
    const { error } = await createClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next())}` } });
    if (error) setState("failed");
  };
  // Google refuses to sign anybody in inside another app, so the button first opens Safari, where signing in goes on by itself.
  const out = () => {
    const url = new URL(next(), location.origin);
    url.searchParams.set("go", "1");
    const to = wayOut(navigator.userAgent, url.toString());
    if (!to) return setState("steps");
    setState("busy");
    const still = setTimeout(() => setState("steps"), 2500);
    document.addEventListener("visibilitychange", () => { clearTimeout(still); setState("idle"); }, { once: true });
    location.assign(to);
  };
  const start = useRef(google);
  useEffect(() => { start.current = google; });
  useEffect(() => {
    const url = new URL(location.href);
    // They tapped the Google button there already. Once only, so coming back from Google doesn't send them there again.
    if (inApp(navigator.userAgent) || url.searchParams.get("go") !== "1") return;
    url.searchParams.delete("go");
    window.history.replaceState(null, "", url);
    if (!box.current?.open) box.current?.showModal();
    void start.current();
  }, [box]);
  const iphone = app && device() === "iphone", browser = iphone ? "Safari" : "your browser";
  const steps: ReactNode[] = [<>Tap <DotsThree size={24} weight="bold" className="inline" aria-label="the three dots" /> at the top</>, <b key="b" className="font-semibold">{iphone ? "Open in external browser" : "Open in browser"}</b>, "Sign in with Google there"];
  if (mail.sent && !app) return <Panel ref={box} aria-label="Sign in with a code"><div className="px-5 pb-6 pt-7"><EmailCode mail={mail} sent={mail.sent} heading={(says) => <h2 className={H2}>{says}</h2>} /></div></Panel>;
  return (
    <Panel ref={box} aria-label={title} onClose={() => setState("idle")}>
      <div className="px-5 pb-6 pt-4">
        <Among faces={faces} />
        <h2 className={`${H2} text-center`}>{title}</h2>
        <p className="mt-1.5 text-center text-mut">{line}</p>
        {state === "steps" ? (
          <>
            <p className="mt-4 font-medium">Open it in {browser} first. {kept}</p>
            <ol className="mt-3 overflow-hidden rounded-card border border-edge bg-card">
              {steps.map((s, i) => <li key={i} className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0"><span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-tint text-sm font-semibold text-tk">{i + 1}</span><span>{s}</span></li>)}
            </ol>
            <button type="button" onClick={() => void copyLink(next(), `Paste it in ${browser}`)} className="mt-2 min-h-11 w-full font-semibold text-acc">Or copy the link</button>
          </>
        ) : <button type="button" disabled={state === "busy"} onClick={app ? out : google} className="btn mt-5 w-full px-5 disabled:opacity-60">Continue with Google</button>}
        {/* Inside another app they would be signed in there only, not in their own browser. */}
        {!app && <div className="mt-2.5"><EmailBox mail={mail} /></div>}
        {around && <Link href="/explore" className="mt-1.5 flex min-h-11 items-center justify-center text-sm font-medium text-mut underline decoration-cl underline-offset-4">Look around first</Link>}
        <p className={`${around ? "" : "mt-3"} text-center text-sm text-mut`}>You choose what friends see. <PrivacyLinks /></p>
        {state === "failed" && <p role="alert" className="mt-3 text-center text-sm font-medium text-bad">Google sign-in didn’t start. Try again.</p>}
      </div>
    </Panel>
  );
}

/** One button at the bottom, on a computer beside the list. It makes the account and follows the list at once. */
export function SaveBar({ list, look = "bar" }: { list: OpenInfo; /** small: in a bar with the count. follow: the button on top of one of our lists. */ look?: "bar" | "small" | "follow" | "join" }) {
  const on = useOpenTicks(list.id), small = look === "small" || look === "follow", second = look === "small" && !!list.ours;
  const box = useRef<HTMLDialogElement>(null), next = () => back(list.path, readTicks(list.id));
  const open = () => {
    if (list.signedIn) return location.assign(next());
    // Opened in Safari from here, the page asks at once to save.
    if (inApp(navigator.userAgent)) { const url = new URL(location.href); url.searchParams.set("save", "1"); window.history.replaceState(null, "", url); }
    box.current?.showModal();
  };
  // Came from the browser of another app with "save" in the address: go on where they were.
  useEffect(() => { if (!second && !inApp(navigator.userAgent) && new URLSearchParams(location.search).get("save") === "1" && !box.current?.open) box.current?.showModal(); }, [second]);
  const says = look === "follow" ? "Follow" : list.together ? "Join" : list.signedIn ? "Follow" : "Save my list";
  const kept = on.length ? `your ${on.length === 1 ? "tick" : `${on.length.toLocaleString("en")} ticks`}` : `track of your ${list.track}`;
  return (
    <>
      <div className={look === "join" ? "mt-5" : small ? "shrink-0" : `${BAR} ${list.signedIn ? OVER_TABS : AT_BOTTOM}`}><button type="button" onClick={open} className={look === "follow" ? "tap-tall relative inline-flex min-h-10 items-center rounded-full bg-tint px-5 text-sm font-semibold text-tk" : `btn rounded-full! px-6 ${small ? "" : look === "join" ? "w-full" : "w-full shadow-xl desk:shadow-none"}`}>{says}</button></div>
      <SavePanel ref={box} title={list.together ? `Join ${list.name}` : "Save my list"} line={`${list.together ? "You do it together, and" : `Follow ${list.ours ? list.name : "this list"} and`} keep ${kept}`} faces={[{ face: list.face, n: on.length }]} next={next} around />
    </>
  );
}

/** Follows the list with what they ticked on it on this device, and forgets that here once it is saved. */
export async function keepTicks(list: string, code: string | null, part: string | null = null): Promise<boolean> {
  const all = readTicks(list);
  for (let i = 0; i === 0 || i < all.length; i += 500) if (!(await saveOpen({ list, code, things: all.slice(i, i + 500), part })).ok) return false;
  clearTicks(list);
  return true;
}

/** Back from signing in: follows the list with what they ticked, and goes Home. */
export function SaveNow({ list }: { list: { id: string; name: string; code: string | null; /** Only this part of it. */ part?: string | null } }) {
  const [failed, setFailed] = useState(false), started = useRef(false);
  const save = async () => {
    setFailed(false);
    try {
      if (!(await keepTicks(list.id, list.code, list.part))) return setFailed(true);
      // Not through the router: Home reads everything afresh, and this page is gone from the way back.
      location.replace("/");
    } catch (e) { unstable_rethrow(e); setFailed(true); }
  };
  const run = useRef(save);
  useEffect(() => { run.current = save; });
  useEffect(() => { if (!started.current) { started.current = true; void run.current(); } }, []);
  return (
    <div className="grid justify-items-center gap-3 px-4 pt-32 text-center">
      <p role="status" className={H2}>{failed ? "Not saved yet" : "Saving your list"}</p>
      <p className="text-mut">{failed ? "Your ticks are still here." : list.name}</p>
      {failed && <button type="button" onClick={() => void save()} className="btn mt-2 px-8">Try again</button>}
    </div>
  );
}
