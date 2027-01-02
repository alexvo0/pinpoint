"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, BookBookmark, Compass, GearSix, Heart, House, NotePencil, Plus, SlidersHorizontal, UsersThree } from "@phosphor-icons/react";
import { useGoing } from "@/components/going";
import { CategoryTile } from "@/components/icon";
import { openLog } from "@/components/log-host";
import { Round } from "@/components/profile/round";
import { FIND_ID } from "@/lib/explore";
import { askMade, keepSide, keptMade, keptSide, onMade, onSide, type SideRow } from "@/lib/side";
import type { MadeCount } from "@/lib/made";
import { NewsPanel } from "@/components/news-panel";

export type SideMe = { name: string; username: string; photo: string | null };
/** The page of a list somebody made, or an invitation, for who came through a link and has no account: nothing around it but the list. */
export const ALONE = /^\/([^/]+\/l|s|i)\/[^/]+$/;

const PAGES = [
  { href: "/", label: "Home", Icon: House, own: false }, { href: "/explore", label: "Explore", Icon: Compass, own: false }, { href: "/diary", label: "Diary", Icon: BookBookmark, own: true },
  { href: "/later", label: "For later", Icon: Heart, own: true }, { href: "/friends", label: "Friends", Icon: UsersThree, own: true },
] as const;
const LIT = "bg-[var(--main)] font-semibold shadow-[0_1px_4px_rgba(40,25,110,.09)]";
const ONLY_WIDE = "hidden wide:block";

/** On Explore the cursor goes to its search field; from elsewhere Explore opens with it. */
function toSearch(open: () => void) {
  const field = document.getElementById(FIND_ID);
  if (field?.offsetParent) field.focus(); else open();
}

/** Your lists, asked after the page. `at` changes each time the page is drawn again, after a tick or a follow for example. Home has them already and hands them over (HomeLists). */
function useMyLists(me: boolean, at: number, path: string) {
  const [rows, setRows] = useState<SideRow[]>([]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- what is kept can only be read here, before the first paint
  useLayoutEffect(() => { if (me) setRows(keptSide()); }, [me]);
  useEffect(() => onSide(setRows), []);
  const home = path === "/";
  useEffect(() => {
    if (!me || home || !window.matchMedia("(min-width: 1000px)").matches) return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      fetch("/side", { cache: "no-store", signal: stop.signal }).then((r) => (r.ok ? r.json() as Promise<SideRow[]> : null)).then((got) => { if (got) keepSide(got); }, () => {});
    }, 900);
    return () => { clearTimeout(t); stop.abort(); };
    // Going to another page asks nothing: the numbers only move with `at`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, at]);
  return rows;
}

/** How many lists you made and what there is to do on them: a line of its own for who makes lists. */
function useMade(me: boolean, at: number) {
  const [made, setMade] = useState<MadeCount | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- what is kept can only be read here, before the first paint
  useLayoutEffect(() => { if (me) setMade(keptMade()); }, [me]);
  useEffect(() => onMade(setMade), []);
  useEffect(() => {
    if (!me || !window.matchMedia("(min-width: 1000px)").matches) return;
    const stop = new AbortController(), t = setTimeout(() => void askMade(stop.signal), 1200);
    return () => { clearTimeout(t); stop.abort(); };
  }, [me, at]);
  return me ? made : null;
}

/** The left column of a computer, on every page (Alex, 2 Jan 2027): where you can go, and your lists. Narrow, it is only icons. */
export function Side({ appName, me, news, at }: { appName: string; me: SideMe | null; news: number; /** When the page was drawn. */ at: number }) {
  const path = usePathname(), to = useGoing(), router = useRouter(), now = to ?? path;
  const rows = useMyLists(!!me, at, path), made = useMade(!!me, at), [panel, setPanel] = useState(false);
  // "/" opens search from anywhere, unless you're typing.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || el?.closest("input,textarea,select,[contenteditable]")) return;
      e.preventDefault();
      toSearch(() => router.push("/explore?find="));
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [router]);
  if (!me && ALONE.test(path)) return null;
  const line = "flex items-center justify-center gap-3 rounded-[12px] wide:justify-start";
  const bell = me && (
    <Link href="/notifications" aria-label={news ? `Notifications, ${news} new` : "Notifications"} title="Notifications" aria-current={now === "/notifications" ? "page" : undefined}
      data-bell aria-haspopup="dialog" aria-expanded={panel} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || now === "/notifications") return; e.preventDefault(); setPanel(!panel); }}
      className={`relative grid size-10 shrink-0 place-items-center rounded-full ${panel || now === "/notifications" ? LIT : "hover:bg-ink/5"}`}>
      <Bell size={20} weight={panel || now === "/notifications" ? "fill" : "regular"} className={panel ? "text-acc" : ""} aria-hidden />
      {news > 0 && <span aria-hidden className="absolute right-0 top-0 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--b2)] px-1 text-[11px] font-semibold text-white">{news > 99 ? "99+" : news}</span>}
    </Link>
  );
  return (
    <aside data-side data-bar aria-label="Menu" className="sticky top-0 z-30 hidden h-dvh w-[76px] shrink-0 flex-col px-2 pb-3 pt-4 desk:flex wide:w-[248px] wide:px-3 wider:w-[276px]">
      <div className="mb-3 flex items-center justify-center wide:justify-between wide:px-2.5">
        <Link href="/" aria-label={appName} className="font-display text-[23px] font-semibold lowercase tracking-[-0.03em]"><span aria-hidden className="wide:hidden">{appName[0]}</span><span aria-hidden className="hidden wide:inline">{appName}</span></Link>
        <span className={ONLY_WIDE}>{bell}</span>
      </div>
      <button type="button" data-log aria-label="Log something" title="Log something" aria-haspopup="dialog" onClick={() => openLog()} className="btn mx-auto mb-3 inline-flex size-11 min-h-0! shrink-0 items-center justify-center gap-2 rounded-[14px]! text-[15px]! wide:mx-0 wide:w-full">
        <Plus size={17} weight="bold" aria-hidden /><span className={ONLY_WIDE}>Log something</span>
      </button>
      {bell && <span className="mx-auto mb-1 wide:hidden">{bell}</span>}
      <nav aria-label="Main" className="space-y-0.5">
        {PAGES.filter((p) => me || !p.own).map(({ href, label, Icon }) => {
          const on = now === href;
          return (
            <Link key={href} href={href} title={label} aria-current={on ? "page" : undefined} className={`${line} h-10 text-[15px] wide:px-2.5 ${on ? LIT : "font-medium text-mut hover:bg-ink/5 hover:text-ink"}`}>
              <Icon size={20} weight={on ? "fill" : "regular"} className={on ? "text-acc" : ""} aria-hidden /><span className="sr-only wide:not-sr-only">{label}</span>
            </Link>
          );
        })}
        {made && made.lists > 0 && (
          <Link href="/made" title="Made by you" aria-current={now === "/made" ? "page" : undefined} className={`relative ${line} h-10 text-[15px] wide:px-2.5 ${now === "/made" ? LIT : "font-medium text-mut hover:bg-ink/5 hover:text-ink"}`}>
            <NotePencil size={20} weight={now === "/made" ? "fill" : "regular"} className={now === "/made" ? "text-acc" : ""} aria-hidden /><span className="sr-only wide:not-sr-only wide:flex-1">Made by you</span>
            {made.todo > 0 && <span aria-label={`${made.todo} to do`} className="absolute right-0.5 top-0 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--todo)] px-1 text-xs font-semibold text-[var(--todo-ink)] wide:static wide:h-6 wide:min-w-6 wide:text-[13px]">{made.todo}</span>}
          </Link>
        )}
      </nav>
      {panel && <NewsPanel onClose={() => setPanel(false)} />}
      {rows.length > 0 && me ? (
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          <div className="hidden h-9 shrink-0 items-center justify-between pl-2.5 pr-1 text-[13px] font-medium text-mut wide:flex">
            <h2>Your lists</h2><Link href="/?edit=1" aria-label="Arrange your lists" title="Arrange your lists" className="grid size-8 place-items-center rounded-full hover:bg-ink/5 hover:text-ink"><SlidersHorizontal size={16} aria-hidden /></Link>
          </div>
          <ul className="min-h-0 flex-1 space-y-px overflow-y-auto overscroll-contain pb-5 [mask-image:linear-gradient(#000_calc(100%-24px),transparent)] [scrollbar-width:none]">
            {rows.map((l) => {
              const on = now === l.href;
              return (
                <li key={l.id}><Link href={l.href} title={l.name} aria-current={on ? "page" : undefined} className={`${line} min-h-10 py-1 text-[14.5px] wide:gap-2.5 wide:px-2 ${on ? LIT : "font-medium hover:bg-ink/5"}`}>
                  <CategoryTile categoryKey={l.categoryKey} look={l.look} size={28} />
                  <span className="sr-only min-w-0 flex-1 truncate wide:not-sr-only wide:truncate">{l.name}</span>
                  <span className={`${ONLY_WIDE} text-[13px] font-normal tabular-nums text-mut`}>{l.done.toLocaleString("en")}</span>
                </Link></li>
              );
            })}
          </ul>
        </div>
      ) : <div className="flex-1" />}
      {me ? (
        <div className="flex items-center justify-center gap-1 pt-2">
          <Link href={`/u/${me.username}`} title="Your profile" aria-current={now.toLowerCase() === `/u/${me.username}`.toLowerCase() ? "page" : undefined} className={`${line} min-h-11 min-w-0 wide:flex-1 wide:gap-2.5 wide:px-2 ${now.toLowerCase() === `/u/${me.username}`.toLowerCase() ? LIT : "font-semibold hover:bg-ink/5"}`}>
            <Round name={me.name} username={me.username} photo={me.photo} mine size={32} /><span className="sr-only min-w-0 truncate text-[14.5px] wide:not-sr-only wide:truncate">{me.name}</span>
          </Link>
          <Link href="/settings" aria-label="Settings" title="Settings" className={`hidden size-10 shrink-0 place-items-center rounded-full wide:grid ${now === "/settings" ? LIT : "text-mut hover:bg-ink/5 hover:text-ink"}`}><GearSix size={19} aria-hidden /></Link>
        </div>
      ) : <Link href="/login" className="flex min-h-11 items-center justify-center rounded-[14px] text-[15px] font-semibold text-acc hover:bg-ink/5">Sign in</Link>}
    </aside>
  );
}
