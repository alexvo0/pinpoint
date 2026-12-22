"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, House, User } from "@phosphor-icons/react";

const TABS = [
  { href: "/", label: "Home", Icon: House, match: (p: string) => p === "/" || p.startsWith("/l/") || p.startsWith("/e/") },
  { href: "/explore", label: "Explore", Icon: Compass, match: (p: string) => p.startsWith("/explore") },
  { href: "/me", label: "Profile", Icon: User, match: (p: string) => p.startsWith("/u/") || p === "/me" },
];

export function TopBar({ appName }: { appName: string }) {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 hidden border-b border-cl bg-bg/85 backdrop-blur desk:block">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-6">
        <Link href="/" className="font-display text-[22px] font-semibold tracking-[-0.03em] lowercase">{appName}</Link>
        <nav className="flex gap-1" aria-label="Main">
          {TABS.map(({ href, label, match }) => (
            <Link key={href} href={href} aria-current={match(path) ? "page" : undefined}
              className={`rounded-tabs px-3 py-2 text-[15px] font-medium ${match(path) ? "bg-segb text-ink" : "text-mut hover:text-ink"}`}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function TabBar() {
  const path = usePathname();
  return (
    <nav aria-label="Main"
      className="glass fixed inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-sm justify-around rounded-full px-2 py-1.5 desk:hidden">
      {TABS.map(({ href, label, Icon, match }) => {
        const on = match(path);
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined}
            className={`flex min-h-11 min-w-16 flex-col items-center justify-center rounded-full text-[11px] font-medium ${on ? "text-ink" : "text-mut"}`}>
            <Icon size={24} weight={on ? "fill" : "regular"} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
