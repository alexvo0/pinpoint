import Link from "next/link";
import { Bell as Icon } from "@phosphor-icons/react/dist/ssr";

/** In the corner of Home: what is new for you, with how much of it you haven't seen. Without a number nothing is new (Alex, 30 Dec 2026). */
export function Bell({ n }: { n: number }) {
  return (
    <Link href="/notifications" aria-label={n ? `Notifications, ${n} new` : "Notifications"} title="Notifications" className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-edge bg-pill text-ink hover:bg-segb">
      <Icon size={21} aria-hidden />
      {/* Not in the Home that is kept on this device: by then it may be seen. */}
      {n > 0 && <span data-once aria-hidden className="absolute -right-0.5 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--b2)] px-1 text-xs font-semibold text-white ring-2 ring-bg">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}
