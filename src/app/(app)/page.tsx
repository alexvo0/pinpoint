import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { CaretDown, CaretRight, Compass, GearSix, Plus, Trophy } from "@phosphor-icons/react/dist/ssr";
import { onPhone } from "@/lib/phone";
import { getHomeLists, getList, getUser, listOpts, type Count, type HomeList, type HomeNumbers } from "@/lib/data";
import { CategoryTile } from "@/components/icon";
import { Bar, Count as CountText, Ring } from "@/components/progress";
import { PartLine } from "@/components/list-name";
import { listHref, type PartCount } from "@/lib/list-parts";
import { SearchLink } from "@/components/search-link";
import { ListView } from "@/components/list-view";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main>
      <div className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
        <Suspense fallback={<HomeSkeleton />}>
          <HomeContent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

function HomeSkeleton() {
  return <div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />;
}

async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const [user, { lists, numbers }, sp, phone] = await Promise.all([getUser(), getHomeLists(), searchParams, onPhone()]);
  const pick = typeof sp.l === "string" ? sp.l : lists[0]?.slug;
  // A line below a list is lit when you look at that part, otherwise the list itself.
  const part = typeof sp.part === "string" ? sp.part : null;

  return (
    <div className="desk:grid desk:grid-cols-[minmax(320px,420px)_1fr] desk:gap-8">
      <section aria-labelledby="my-lists">
        <div className="flex items-center justify-between gap-3">
          <h1 id="my-lists" className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Your lists</h1>
          <nav aria-label="Shortcuts" className="flex shrink-0 gap-2">
            <Link href="/explore" aria-label="Explore lists" title="Explore lists" className={`${ROUND} desk:hidden`}><Compass size={22} aria-hidden /></Link>
            <Link href="/make" aria-label="Add your own list" title="Add your own list" className={ROUND}><Plus size={20} aria-hidden /></Link>
            <Link href="/settings" aria-label="Settings" title="Settings" className={ROUND}><GearSix size={22} aria-hidden /></Link>
          </nav>
        </div>
        <SearchLink />
        {!user && (
          <p className="mt-3 text-sm text-mut">
            <Link href="/login" className="font-medium text-acc">Sign in</Link> to keep what you tick.
          </p>
        )}
        {lists.length === 0 ? (
          <p className="mt-5 rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">
            Lists you follow stand here.
          </p>
        ) : (
          <Suspense fallback={<ul className={CARD}>{lists.map((l) => <Row key={l.id} list={l} pick={pick} part={part} />)}</ul>}>
            <Counted lists={lists} numbers={numbers} pick={pick} part={part} />
          </Suspense>
        )}
        <ul className={CARD.replace("mt-5", "mt-3")}>
          <More href="/explore" icon={<Compass size={22} weight="duotone" />}>Explore more lists</More>
          <More href="/make" icon={<Plus size={18} weight="bold" />}>Add your own list</More>
        </ul>
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone ? (
          <Suspense key={pick} fallback={<HomeSkeleton />}><ChosenList slug={pick} sp={sp} /></Suspense>
        ) : null}
      </section>
    </div>
  );
}

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card text-ink";

/** The end of your lists: where the next one comes from. */
function More({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={href} className="flex min-h-[58px] items-center gap-3.5 px-4 font-medium hover:bg-bg">
        <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile bg-tint text-tk">{icon}</span>
        <span className="flex-1">{children}</span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </Link>
    </li>
  );
}

const CARD = "mt-5 overflow-hidden rounded-card border border-cl bg-card";
type Lit = { pick: string | undefined; part: string | null };

/** The same rows with their numbers. Finished lists are folded away at the end: Home is for what you are still doing. */
async function Counted({ lists, numbers, ...lit }: Lit & { lists: HomeList[]; numbers: Promise<HomeNumbers> }) {
  const { counts, lines } = await numbers;
  const of = (l: HomeList) => counts.get(l.id) ?? { done: 0, total: 0 };
  const finished = lists.filter((l) => of(l).total > 0 && of(l).done >= of(l).total);
  const going = lists.filter((l) => !finished.includes(l));
  const rows = (some: HomeList[]) => some.map((l) => <Row key={l.id} list={l} count={of(l)} lines={lines.get(l.id)} {...lit} />);
  return (
    <>
      {going.length > 0 && <ul className={CARD}>{rows(going)}</ul>}
      {finished.length > 0 && (
        <details className={`group ${going.length ? CARD.replace("mt-5", "mt-3") : CARD}`} open={!going.length || finished.some((l) => l.slug === lit.pick)}>
          <summary className="flex min-h-[58px] cursor-pointer list-none items-center gap-3.5 px-4 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile bg-tint text-tk"><Trophy size={22} weight="duotone" /></span>
            <span className="flex-1 text-base font-medium">Finished</span>
            <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{finished.length}</span>
            <CaretDown size={16} weight="bold" className="text-mut transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="border-t border-line">{rows(finished)}</ul>
        </details>
      )}
    </>
  );
}

/** One list. Without its count yet, the name stands there already. */
function Row({ list: l, count, lines = [], pick, part }: Lit & { list: HomeList; count?: Count; lines?: PartCount[] }) {
  const here = pick === l.slug, line = here ? lines.find((p) => p.id === part) : undefined, on = here && !line;
  const c = count ?? { done: 0, total: 0 };
  const number = count ? <CountText {...count} /> : <span aria-hidden className="h-4 w-14 animate-pulse rounded-full bg-off" />;
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={`/l/${l.slug}`} className="flex min-h-[62px] items-center gap-3.5 px-4 desk:hidden">
        <CategoryTile categoryKey={l.categoryKey} look={l.look} />
        <span className="line-clamp-2 min-w-0 flex-1 py-2 text-base font-medium leading-snug">{l.name}</span>
        {number}
        <Ring {...c} categoryKey={l.categoryKey} look={l.look} size={36} />
      </Link>
      <Link href={`/?l=${l.slug}`} scroll={false} aria-current={on ? "true" : undefined}
        className={`hidden min-h-[62px] items-center gap-3.5 px-4 desk:flex ${on ? "bg-tint/50" : "hover:bg-bg"}`}>
        <CategoryTile categoryKey={l.categoryKey} look={l.look} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-base font-medium leading-snug">{l.name}</span>
          <span className="mt-1.5 block"><Bar {...c} /></span>
        </span>
        {number}
      </Link>
      <Lines list={l} lines={lines} lit={line?.id ?? null} />
    </li>
  );
}

/** A few parts of a list, small and below it, each with its own count. */
function Lines({ list, lines, lit }: { list: HomeList; lines: PartCount[]; lit: string | null }) {
  if (!lines.length) return null;
  const row = "min-h-10 items-center gap-3 pl-[70px] pr-4";
  return (
    <ul aria-label={`Parts of ${list.name}`} className="pb-2">
      {lines.map((p) => {
        const inner = (
          <>
            <PartLine part={p} className="flex-1" />
            <span className="whitespace-nowrap text-sm text-mut">
              <span className="font-semibold text-ink">{p.done.toLocaleString("en")}</span> of {p.total.toLocaleString("en")}
            </span>
          </>
        );
        return (
          <li key={p.id}>
            <Link href={listHref(list.slug, p.id)} className={`flex desk:hidden ${row}`}>{inner}</Link>
            <Link href={`/?l=${list.slug}&part=${p.id}`} scroll={false} aria-current={lit === p.id ? "true" : undefined}
              className={`hidden desk:flex ${row} ${lit === p.id ? "bg-tint/50" : "hover:bg-bg"}`}>{inner}</Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The list chosen on a computer. Streams on its own so the left half shows at once. */
async function ChosenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
