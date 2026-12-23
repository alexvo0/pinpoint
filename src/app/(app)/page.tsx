import { Suspense, type ComponentProps } from "react";
import Link from "next/link";
import { Check, Compass, GearSix, Plus, SlidersHorizontal } from "@phosphor-icons/react/dist/ssr";
import { onPhone } from "@/lib/phone";
import { getHomeLists, getList, getUser, listOpts, type HomeNumbers } from "@/lib/data";
import { HomeLists } from "@/components/home-lists";
import { SearchLink } from "@/components/search-link";
import { ListView } from "@/components/list-view";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main>
      <div className="mx-auto max-w-[1400px] px-4 pb-16 pt-6 desk:px-6 desk:pb-0">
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
  const [user, { lists, themes, numbers }, sp, phone] = await Promise.all([getUser(), getHomeLists(), searchParams, onPhone()]);
  const top = lists.find((l) => l.onHome);
  const pick = typeof sp.l === "string" ? sp.l : top?.slug;
  // The part you look at, if any: its line below the list is lit then.
  const part = typeof sp.part === "string" ? sp.part : typeof sp.l === "string" ? null : (top?.parts?.length === 1 ? top.parts[0].id : null);
  const home = { lists, themes, pick, part };

  return (
    <div className="desk:grid desk:grid-cols-[minmax(320px,420px)_1fr] desk:gap-8">
      <section aria-labelledby="my-lists">
        <div className="flex items-center justify-between gap-3">
          <h1 id="my-lists" className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Your lists</h1>
          <nav aria-label="Shortcuts" className="flex shrink-0 gap-2">
            <Link href="/explore" aria-label="Explore lists" title="Explore lists" className={`${ROUND} desk:hidden`}><Compass size={22} aria-hidden /></Link>
            <Link href="/make" aria-label="Add your own list" title="Add your own list" className={ROUND}><Plus size={20} aria-hidden /></Link>
            {/* Settings are on your profile. Without an account there is no profile, so they stand here. */}
            {!user
              ? <Link href="/settings" aria-label="Settings" title="Settings" className={ROUND}><GearSix size={22} aria-hidden /></Link>
              : lists.length > 0 && <Link href="/home" aria-label="Set up Home" title="Set up Home" className={ROUND}><SlidersHorizontal size={20} aria-hidden /></Link>}
            <LogLink signedIn={!!user} />
          </nav>
        </div>
        <SearchLink />
        {!user && (
          <p className="mt-3 text-sm text-mut">
            <Link href="/login" className="font-medium text-acc">Sign in</Link> to keep what you tick.
          </p>
        )}
        <Suspense fallback={<HomeLists {...home} />}><Counted {...home} numbers={numbers} /></Suspense>
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone ? (
          <Suspense key={pick} fallback={<HomeSkeleton />}><ChosenList slug={pick} sp={part ? { ...sp, part } : sp} /></Suspense>
        ) : null}
      </section>
    </div>
  );
}

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card text-ink";

/** Log something: search for it, then its form. Floats within reach of a thumb on a phone, stands in the row on a computer. */
function LogLink({ signedIn }: { signedIn: boolean }) {
  return (
    <Link href={signedIn ? "/search?log=1" : `/login?next=${encodeURIComponent("/search?log=1")}`} title="Log something"
      className="btn fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+70px)] right-4 z-20 inline-flex min-h-[54px] items-center gap-2 rounded-full! pl-4 pr-5 shadow-lg shadow-black/25 desk:static desk:min-h-11! desk:pl-3.5 desk:pr-4 desk:text-[15px]! desk:shadow-none">
      <Check size={20} weight="bold" aria-hidden />Log<span className="sr-only"> something</span>
    </Link>
  );
}

/** The same lists with their numbers, as soon as those are counted. */
async function Counted({ numbers, ...rest }: Omit<ComponentProps<typeof HomeLists>, "numbers"> & { numbers: Promise<HomeNumbers> }) {
  return <HomeLists {...rest} numbers={await numbers} />;
}

/** The list chosen on a computer. Streams on its own so the left half shows at once. */
async function ChosenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
