"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowBendUpRight, CaretRight, ChatText, EyeSlash, ImageSquare, Lightbulb, Prohibit, SealCheck, UserPlus, UsersThree } from "@phosphor-icons/react";
import { noticesSeen } from "@/app/own-list-actions";
import type { Notice } from "@/lib/own-lists-data";
import { APP_NAME } from "@/lib/site";

/** "McDonald's Zaandam, Ankersmidplein 17" on McDonald's is "Ankersmidplein 17". */
const short = (thing: string | null | undefined, list: string) => !thing ? "A place" : thing.startsWith(`${list} `) && thing.includes(", ") ? thing.slice(thing.indexOf(", ") + 2) : thing;

function show({ kind, n, reason, thing, list }: Notice) {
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
    case "visual": return { Icon: ImageSquare, title: `${list.name} misses something for its large photos`, line: "After a week it shows as a checklist", href: edit };
    case "given": return { Icon: UserPlus, title: `${list.name} is yours now`, line: null, href: edit };
    case "invited": return { Icon: UserPlus, title: `A friend asks you to help with ${list.name}`, line: null, href: `/l/${list.slug}` };
    case "used": return { Icon: Lightbulb, title: n === 1 ? `Your idea for ${list.name} was used` : `${n} of your ideas for ${list.name} were used`, line: null, href: `/l/${list.slug}` };
    case "not_used": return { Icon: Lightbulb, title: n === 1 ? `Your idea for ${list.name} was not used` : `${n} ideas for ${list.name} were not used`, line: null, href: `/l/${list.slug}` };
  }
}

/** What happened to the lists you made or helped with. Seen once it was on screen; it stays until you leave the page. */
export function Notices({ items }: { items: Notice[] }) {
  // Once seen the page comes again without them: these stay.
  const [shown, setShown] = useState(items);
  if (!shown.length && items.length) setShown(items);
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!shown.length || !ref.current) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { io.disconnect(); void noticesSeen(shown.map((x) => x.id)).catch(() => {}); }
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [shown]);
  if (!shown.length) return null;
  return (
    <ul ref={ref} data-once aria-label="New about your lists" className="mt-6 mb-5 overflow-hidden rounded-card bg-tint">
      {shown.map((x) => {
        const { Icon, title, line, href } = show(x);
        return (
          <li key={x.id} className="border-b border-line last:border-b-0">
            <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
              <Icon size={23} className="shrink-0 text-tk" aria-hidden />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block font-medium">{title}</span>{line && <span className="block text-sm text-mut">{line}</span>}</span>
              <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
