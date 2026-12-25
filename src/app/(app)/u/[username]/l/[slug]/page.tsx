import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { countWord } from "@/lib/categories";
import { notFound, redirect } from "next/navigation";
import { CategoryTile } from "@/components/icon";
import { Back } from "@/components/profile/back";
import { Round } from "@/components/profile/round";
import { getMyProfile, getUser } from "@/lib/data";
import { doneText } from "@/lib/total";
import { photoUrl } from "@/lib/images";
import { getComparison, type CompareTab } from "@/lib/profile";

export const metadata: Metadata = { title: "Compare", robots: { index: false } };

const PAGE = 100, MOST = 500;
type Props = PageProps<"/u/[username]/l/[slug]">;

export default function ComparePage(props: Props) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <Compare {...props} />
      </Suspense>
    </main>
  );
}

/** One list, a friend and you. It opens on what they did and you didn't. */
async function Compare({ params, searchParams }: Props) {
  const [{ username, slug }, sp] = await Promise.all([params, searchParams]);
  const tab: CompareTab = sp.tab === "both" || sp.tab === "me" ? sp.tab : "them";
  const limit = Math.min(Math.max(Number(sp.n) || PAGE, PAGE), MOST);
  // The database only compares for people who are signed in.
  if (!(await getUser())) redirect(`/login?next=${encodeURIComponent(`/u/${username}/l/${slug}`)}`);
  const [c, me] = await Promise.all([getComparison(username, slug, tab, limit), getMyProfile()]);
  if (!c || !me) notFound();
  const base = `/u/${c.username}/l/${c.slug}`;
  const tabs: [CompareTab, string, number][] = [["them", `Only ${c.name}`, c.them], ["both", "Both", c.both], ["me", "Only you", c.me]];
  const count = { them: c.them, both: c.both, me: c.me }[tab];
  const empty = { them: `${c.name} did nothing here that you didn't.`, both: "Nothing you both did yet.", me: `You did nothing here that ${c.name} didn't.` }[tab];
  const who = (name: string, photo: string | null, done: number, mine: boolean) => (
    <div className="flex min-w-0 flex-1 items-center gap-3 p-3.5">
      <Round name={name} username={mine ? undefined : c.username} photo={photo} mine={mine} size={44} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{mine ? "You" : name}</span>
        <span className="block text-sm text-mut">{doneText({ done, total: c.total }, c.rule, countWord(c.category, c.word))}</span>
      </span>
    </div>
  );
  return (
    <>
      <Back href={`/u/${c.username}`} label={`Back to ${c.name}`} />
      <h1 className="mt-4 px-1 font-display text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere]">
        <Link href={`/l/${c.slug}`}>{c.list}</Link>
      </h1>
      <div className="mt-4 flex divide-x divide-line rounded-card border border-cl bg-card">
        {who(c.name, c.photo, c.them + c.both, false)}
        {who(me.display_name || me.username, photoUrl(me.avatar_url), c.me + c.both, true)}
      </div>
      <nav aria-label="Show" className="mt-3.5 flex rounded-tabs bg-segb p-1">
        {tabs.map(([key, label, n]) => (
          <Link key={key} href={key === "them" ? base : `${base}?tab=${key}`} replace scroll={false} aria-current={tab === key ? "true" : undefined}
            className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[11px] px-1 text-sm font-medium ${tab === key ? "bg-sel shadow-sm" : "text-mut"}`}>
            <span className="truncate">{label}</span><span className="tabular-nums">{n.toLocaleString("en")}</span>
          </Link>
        ))}
      </nav>
      {c.rows.length ? (
        <ul className="mt-4 overflow-hidden rounded-card border border-cl bg-card">
          {c.rows.map((r) => (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <Link href={`/e/${r.id}/${r.slug}`} className="flex min-h-[60px] items-center gap-3.5 px-4 py-2 hover:bg-bg focus-visible:-outline-offset-2">
                <CategoryTile categoryKey={r.type} />
                <span className="min-w-0">
                  <span className="line-clamp-2 font-medium">{r.name}</span>
                  {r.place && <span className="block truncate text-sm text-mut">{r.place}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="px-5 py-10 text-center text-sm text-mut">{empty}</p>}
      {count > c.rows.length && (limit < MOST
        ? <Link href={`${base}?tab=${tab}&n=${Math.min(limit + PAGE * 2, MOST)}`} replace scroll={false}
            className="mt-4 flex min-h-12 items-center justify-center rounded-card border border-cl bg-card font-medium text-acc">Show more</Link>
        : <p className="mt-4 text-center text-sm text-mut">These are the first {MOST}.</p>)}
    </>
  );
}
