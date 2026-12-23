import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { CaretDown, CaretRight, Compass, GearSix, Plus, Trophy } from "@phosphor-icons/react/dist/ssr";
import { onPhone } from "@/lib/phone";
import { getHomeLists, getList, getUser, listOpts, type HomeList, type HomeNumbers } from "@/lib/data";
import { HomeRow } from "@/components/home-row";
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
  // The part you look at, if any: its line below the list is lit then.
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
          <Suspense fallback={<ul className={CARD}>{lists.map((l) => <HomeRow key={l.id} list={l} pick={pick} part={part} />)}</ul>}>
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
  const rows = (some: HomeList[]) => some.map((l) => <HomeRow key={l.id} list={l} count={of(l)} lines={lines.get(l.id)} {...lit} />);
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

/** The list chosen on a computer. Streams on its own so the left half shows at once. */
async function ChosenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
