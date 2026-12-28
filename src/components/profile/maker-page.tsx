import Link from "next/link";
import type { ReactNode } from "react";
import { CaretRight, InstagramLogo, LinkSimple } from "@phosphor-icons/react/dist/ssr";
import { CategoryTile } from "@/components/icon";
import { ShareButton } from "@/components/open/open-ticking";
import { Round } from "@/components/profile/round";
import { Sponsored } from "@/components/sponsored";
import { plural } from "@/lib/categories";
import { listPhoto } from "@/lib/own-lists";
import type { MakerPage } from "@/lib/own-lists-data";
import { APP_NAME } from "@/lib/site";

/** The profile of somebody who makes lists for others, for the link in their bio: covers first, then their other lists (Alex, 27 Dec 2026). */
export function MakerProfile({ m, mine, signedIn, friend, children }: { m: MakerPage; mine: boolean; signedIn: boolean; /** To ask them as a friend. */ friend: ReactNode; /** What they follow, when they show that. */ children: ReactNode }) {
  const large = m.lists.filter((l) => l.cover), rest = m.lists.filter((l) => !l.cover);
  const size = (l: MakerPage["lists"][number]) => `${l.things.toLocaleString("en")} ${plural(l.category, l.things)}`;
  const link = "inline-flex min-h-11 max-w-full items-center gap-1.5 font-medium text-acc";
  return (
    <div data-alone={signedIn ? undefined : ""} className="mx-auto max-w-[880px]">
      <div className="flex min-h-11 items-center justify-between gap-3">
        {mine ? <Link href="/settings" className="inline-flex min-h-11 items-center font-semibold text-acc">Back to settings</Link>
          : <Link href="/" className={`font-display text-[21px] font-semibold lowercase tracking-[-0.03em] ${signedIn ? "desk:invisible" : ""}`}>{APP_NAME}</Link>}
        <ShareButton path={`/u/${m.username}`} name={m.name} />
      </div>
      <div className="mt-4 flex flex-col items-center text-center">
        <Round name={m.name} username={m.username} photo={m.photo} size={88} />
        <h1 className="mt-3.5 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{m.name}</h1>
        <p className="mt-2 max-w-md text-mut">{m.bio}</p>
        {(m.instagram || m.website) && <p className="mt-1 flex max-w-full flex-wrap justify-center gap-x-5">
          {m.instagram && <a href={`https://www.instagram.com/${m.instagram}/`} rel="nofollow noopener" target="_blank" className={link}><InstagramLogo size={18} aria-label="Instagram" />{m.instagram}</a>}
          {m.website && <a href={m.website} rel="nofollow noopener" target="_blank" className={link}><LinkSimple size={18} aria-hidden /><span className="truncate">{new URL(m.website).host.replace(/^www\./, "")}</span></a>}
        </p>}
        {friend}
      </div>
      <ul className="mt-6 grid gap-3 desk:grid-cols-2 desk:gap-4">
        {large.map((l) => (
          <li key={l.id}><Link href={l.path} className="relative flex aspect-[12/5] flex-col justify-end overflow-hidden rounded-[24px] bg-[#120E26] p-4 text-white desk:aspect-[3/2]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={listPhoto(l.cover!)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
            <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,transparent_10%,rgba(10,6,28,.88))]" />
            <span className="relative font-display text-[23px] font-semibold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">{l.name}</span>
            <span className="relative text-sm text-white/85">{size(l)}{l.paid && <Sponsored photo className="ml-2" />}</span>
          </Link></li>
        ))}
      </ul>
      {rest.length > 0 && <ul aria-label="More lists" className="mt-4 overflow-hidden rounded-card border border-cl bg-card">
        {rest.map((l) => <li key={l.id} className="border-b border-line last:border-b-0"><Link href={l.path} className="flex min-h-[60px] items-center gap-3 px-4 py-2 hover:bg-bg">
          <CategoryTile categoryKey={l.category} look={{ icon: l.icon, hue: l.hue } as never} /><span className="min-w-0 flex-1 leading-snug"><span className="block truncate font-medium">{l.name}</span><span className="block text-sm text-mut">{size(l)}{l.paid && <Sponsored className="ml-2" />}</span></span><CaretRight size={16} className="text-mut" aria-hidden /></Link></li>)}
      </ul>}
      {children}
    </div>
  );
}
