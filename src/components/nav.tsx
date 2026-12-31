"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Compass, House, MagnifyingGlass, User } from "@phosphor-icons/react";
import { useGoing } from "@/components/going";
import { LogButton } from "@/components/log-host";
import { FIND_ID } from "@/lib/explore";

const TABS = [
  { href: "/", label: "Home", Icon: House, match: (p: string) => p === "/" || p.startsWith("/l/") || p.startsWith("/e/") || p === "/notifications" },
  { href: "/explore", label: "Explore", Icon: Compass, match: (p: string) => p.startsWith("/explore") },
  { href: "/me", label: "Profile", Icon: User, match: (p: string, me: string) => p.toLowerCase() === me.toLowerCase() || ["/me", "/diary", "/later", "/friends", "/settings", "/suggestions"].includes(p) },
];

/** On Explore the cursor goes to its search field; from elsewhere Explore opens with it. */
function toSearch(open: () => void) {
  const field = document.getElementById(FIND_ID);
  if (field?.offsetParent) field.focus(); else open();
}

/** The page of a list somebody made, or an invitation, for who came through a link and has no account: nothing around it but the list. `/me`: signed out. */
const alone = (path: string, me: string) => me === "/me" && /^\/([^/]+\/l|s|i)\/[^/]+$/.test(path);

/** Something new stands behind the bell on Home. On Home itself the bell says it. */
const Dot = ({ className = "" }: { className?: string }) => <span role="img" aria-label="New notifications" className={`size-2 rounded-full bg-acc ${className}`} />;

export function TopBar({ appName, news, me }: { appName: string; news: boolean; /** Address of your profile. */ me: string }) {
  const path = usePathname();
  const router = useRouter();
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
  if (alone(path, me)) return null;
  return (
    <header data-bar className="sticky top-0 z-30 hidden border-b border-cl bg-bg/85 backdrop-blur desk:block">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-6">
        <Link href="/" className="font-display text-[22px] font-semibold tracking-[-0.03em] lowercase">{appName}</Link>
        <nav className="flex gap-1" aria-label="Main">
          {TABS.map(({ href, label, match }) => (
            <Link key={href} href={href === "/me" ? me : href} aria-current={match(path, me) ? "page" : undefined}
              className={`rounded-tabs px-3 py-2 text-[15px] font-medium ${match(path, me) ? "bg-segb text-ink" : "text-mut hover:text-ink"}`}>
              {label}{href === "/" && news && path !== "/" && path !== "/notifications" && <Dot className="ml-1.5 inline-block align-middle" />}
            </Link>
          ))}
        </nav>
        <Link href="/explore?find=" aria-label="Search (press /)"
          className={`ml-auto min-h-10 w-72 items-center ${path.startsWith("/explore") ? "hidden" : "flex"} gap-2 rounded-full border border-edge bg-pill px-3 text-sm text-mut hover:text-ink`}>
          <MagnifyingGlass size={18} aria-hidden />Search
          <kbd className="ml-auto rounded-md border border-cl px-1.5 text-xs">/</kbd>
        </Link>
        <LogButton size={22} className={`-ml-2 size-10 min-h-10! ${path.startsWith("/explore") ? "ml-auto!" : ""}`} />
      </div>
    </header>
  );
}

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
