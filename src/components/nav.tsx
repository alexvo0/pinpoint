"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { Compass, House, User } from "@phosphor-icons/react";
import { useGoing } from "@/components/going";
import { LogButton } from "@/components/log-host";
import { ALONE } from "@/components/side";

const TABS = [
  { href: "/", label: "Home", Icon: House, match: (p: string) => p === "/" || p.startsWith("/l/") || p.startsWith("/e/") || p === "/notifications" },
  { href: "/explore", label: "Explore", Icon: Compass, match: (p: string) => p.startsWith("/explore") },
  { href: "/me", label: "Profile", Icon: User, match: (p: string, me: string) => p.toLowerCase() === me.toLowerCase() || ["/me", "/diary", "/later", "/friends", "/settings", "/suggestions"].includes(p) },
];

/** `/me`: signed out. */
const alone = (path: string, me: string) => me === "/me" && ALONE.test(path);

/** Something new stands behind the bell on Home. On Home itself the bell says it. */
const Dot = ({ className = "" }: { className?: string }) => <span role="img" aria-label="New notifications" className={`size-2 rounded-full bg-acc ${className}`} />;

export function TabBar({ news, me }: { news: boolean; me: string }) {
  const path = usePathname(), to = useGoing();
  // Making or editing a list has its own button at the bottom.
  if (alone(path, me)) return null;
  if (path === "/make" || /^\/make\/\d+(\/preview)?$/.test(path)) return null;
  return (
    <nav aria-label="Main" data-bar
      className="glass fixed inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-sm justify-around rounded-full px-2 py-1.5 desk:hidden">
      {TABS.map(({ href, label, Icon, match }, i) => {
        // Lit the moment it is tapped, not only once the page is there.
        const on = match(to ?? path, me);
        return (
          <Fragment key={href}>
            {i === 2 && <LogButton size={24} className="size-[48px]" />}
            <Link href={href === "/me" ? me : href} aria-current={on ? "page" : undefined}
              className={`flex min-h-11 min-w-[64px] flex-col items-center justify-center rounded-full text-xs font-medium ${on ? "text-ink" : "text-mut"}`}>
              <span className="relative"><Icon size={24} weight={on ? "fill" : "regular"} />{href === "/" && news && path !== "/" && path !== "/notifications" && <Dot className="absolute -right-1 top-0 ring-2 ring-card" />}</span>
              {label}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
