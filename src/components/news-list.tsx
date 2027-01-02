"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowBendUpRight, Bell, CalendarStar, CaretRight, ChatText, EyeSlash, ImageSquare, Lightbulb, Prohibit, SealCheck, UserCircle, UserPlus, UsersThree } from "@phosphor-icons/react";
import { newsSeen } from "@/app/profile-actions";
import { AnswerButtons, inCommon } from "@/components/profile/friend-button";
import { FriendsSee } from "@/components/profile/friends-see";
import { Round } from "@/components/profile/round";
import type { Asks, News } from "@/lib/news";
import type { FriendsGet } from "@/lib/who-sees";
import { category, countWord } from "@/lib/categories";
import { APP_NAME } from "@/lib/site";
import { CategoryIcon } from "@/components/icon";

/** "McDonald's Zaandam, Ankersmidplein 17" on McDonald's is "Ankersmidplein 17". */
const short = (thing: string | null | undefined, list: string) => !thing ? "A place" : thing.startsWith(`${list} `) && thing.includes(", ") ? thing.slice(thing.indexOf(", ") + 2) : thing;

function show(x: Exclude<News, { kind: "yes" }>) {
  if (x.kind === "profile") return { Icon: UserCircle, title: "Add a photo and username", line: null, href: "/settings#you" };
  const { kind, n, reason, thing, list } = x;
  const edit = `/make/${list.id}`;
  switch (kind) {
    case "approved": return { Icon: SealCheck, title: `${APP_NAME} approved ${list.name}`, line: null, href: `/l/${list.slug}` };
    case "declined": return { Icon: Prohibit, title: `${APP_NAME} did not approve ${list.name}`, line: reason ?? "It left Explore. Its link still works", href: edit };
    case "taken_down": return { Icon: EyeSlash, title: `We took ${list.name} out of sight`, line: "Somebody reported it. Only you can see it now", href: edit };
    case "followers": return { Icon: UsersThree, title: `${n.toLocaleString("en")} people follow ${list.name}`, line: null, href: `${edit}/followers` };
    case "joined": return { Icon: UserPlus, title: n === 1 ? `Somebody joined ${list.name}` : `${n} people joined ${list.name}`, line: null, href: `${edit}?tab=people` };
    case "suggested": return { Icon: ChatText, title: n === 1 ? `Somebody suggested something for ${list.name}` : `${n} ideas for ${list.name}`, line: null, href: `${edit}?tab=people` };
    case "left_off": return { Icon: Prohibit, title: `${short(thing, list.name)} is not on ${list.name}`, line: `${reason ?? "It doesn\u2019t belong there"}. It stays in your diary`, href: `/l/${list.slug}` };
    case "moved": return { Icon: ArrowBendUpRight, title: `${thing} is on ${list.name} now`, line: reason, href: `/l/${list.slug}` };
    case "renewed": return { Icon: CalendarStar, title: [`${list.name} ${n} is out`, haveOf(x.been ?? 0, countWord(x.category ?? null, x.word ?? null))].filter(Boolean).join(". "), line: null, href: `/l/${list.slug}` };
    case "visual": return { Icon: ImageSquare, title: `${list.name} misses something for its large photos`, line: "After a week it shows as a checklist", href: edit };
    case "given": return { Icon: UserPlus, title: `${list.name} is yours now`, line: null, href: edit };
    case "invited": return { Icon: UserPlus, title: `A friend asks you to help with ${list.name}`, line: null, href: `/l/${list.slug}` };
    case "used": return { Icon: Lightbulb, title: n === 1 ? `Your idea for ${list.name} was used` : `${n} of your ideas for ${list.name} were used`, line: null, href: `/l/${list.slug}` };
    case "not_used": return { Icon: Lightbulb, title: n === 1 ? `Your idea for ${list.name} was not used` : `${n} ideas for ${list.name} were not used`, line: null, href: `/l/${list.slug}` };
  }
}

/** "You’ve been to 4", "4 watched". */
const haveOf = (n: number, word: string) => (!n ? null : word === "visited" ? `You\u2019ve been to ${n}` : `${n} ${word}`);
const Group = ({ title, below, children }: { title: string; below?: ReactNode; children: ReactNode }) => <section aria-label={title} className="mt-5"><h2 className="mb-2.5 heading">{title}</h2><ul className="card">{children}</ul>{below}</section>;
/** How many stand in the small panel. */
const FEW = 6;
const ROW = "flex min-h-[64px] items-center gap-3 px-4 py-2";

/** Behind the bell: requests on top, because they need an answer, then the news of a month. Light violet is what you hadn't seen, until you leave the page. */
export function NewsList({ at, asks, news, see, small = false }: { at: string; asks: Asks[]; news: News[]; /** What your friends see. */ see: FriendsGet; /** The newest few, in the panel of a computer. */ small?: boolean }) {
  const keys = [...asks.map((a) => `ask ${a.username}`), ...news.map((n) => n.id)], now = [...asks.filter((a) => a.fresh).map((a) => `ask ${a.username}`), ...news.filter((n) => n.fresh).map((n) => n.id)];
  // Seen now, so the page soon comes again without this: what was new here stays marked.
  const [fresh, setFresh] = useState(now);
  if (now.some((k) => !fresh.includes(k))) setFresh([...new Set([...fresh, ...now])]);
  const any = now.length > 0, told = useRef("");
  useEffect(() => { if (any && told.current !== at) { told.current = at; void newsSeen(at).catch(() => {}); } }, [any, at]);
  if (!keys.length) return <div className={`grid justify-items-center gap-3 text-center text-mut ${small ? "py-10" : "pt-32"}`}><Bell size={44} weight="thin" aria-hidden /><p>Nothing new</p></div>;
  const tint = (key: string) => (fresh.includes(key) ? "bg-tint/45" : "");
  const row = (x: News) => {
    const yes = x.kind === "yes" ? x : null, said = x.kind === "yes" ? null : show(x);
    return (
      <li key={x.id} className={`border-b border-line last:border-b-0 ${small ? "rounded-tile hover:bg-ink/5" : ""} ${tint(x.id)}`}>
        <Link href={yes ? `/u/${yes.username}` : said!.href} className={`${ROW} focus-visible:-outline-offset-2`}>
          {yes ? <Round name={yes.name} username={yes.username} photo={yes.photo} size={42} />
            : <span aria-hidden className="inline-flex size-[42px] shrink-0 items-center justify-center rounded-tile bg-tint text-tk">{x.kind === "renewed" && x.category ? <CategoryIcon name={category(x.category).icon} size={23} /> : said && <said.Icon size={23} />}</span>}
          <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
            <span className="block font-medium">{yes ? `${yes.name} said yes` : said!.title}</span>
            <span className="block text-sm text-mut">{[said?.line, x.when].filter(Boolean).join(" \u00b7 ")}</span>
          </span>
          {!small && <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />}
        </Link>
      </li>
    );
  };
  const week = news.filter((n) => n.week), before = news.filter((n) => !n.week);
  const ask = (a: Asks) => {
        const who = <><Round name={a.name} username={a.username} photo={a.photo} size={42} /><span className="min-w-0 flex-1 leading-snug"><span className="block truncate font-medium">{a.name}</span><span className="block truncate text-sm text-mut">{inCommon(a.common) ?? "Wants to be friends"}</span></span></>;
        return (
          <li key={a.username} className={`flex items-center border-b border-line pr-3 last:border-b-0 ${small ? "rounded-tile" : ""} ${tint(`ask ${a.username}`)}`}>
            {a.page ? <Link href={`/u/${a.username}`} className={`${ROW} min-w-0 flex-1 focus-visible:-outline-offset-2`}>{who}</Link> : <span className={`${ROW} min-w-0 flex-1`}>{who}</span>}
            <AnswerButtons username={a.username} name={a.name} />
          </li>
        );
  };
  if (small) return <ul>{asks.map(ask)}{news.slice(0, Math.max(2, FEW - asks.length)).map(row)}</ul>;
  return (
    <>
      {asks.length > 0 && <Group title="Friend requests" below={<FriendsSee see={see} className="mt-2 px-1" />}>{asks.map(ask)}</Group>}
      {week.length > 0 && <Group title="This week">{week.map(row)}</Group>}
      {before.length > 0 && <Group title="Earlier">{before.map(row)}</Group>}
    </>
  );
}
