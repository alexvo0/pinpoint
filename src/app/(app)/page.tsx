import { Suspense } from "react";
import Link from "next/link";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react/dist/ssr";
import { onPhone } from "@/lib/phone";
import type { ListLook } from "@/lib/categories";
import { getHomeLists, getList, getUser, listOpts, type Counts } from "@/lib/data";
import { CategoryTile } from "@/components/icon";
import { Bar, Count, Ring } from "@/components/progress";
import { ListView } from "@/components/list-view";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="hue-top min-h-dvh">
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
  const [user, { lists, counts }, sp, phone] = await Promise.all([getUser(), getHomeLists(), searchParams, onPhone()]);
  const pick = typeof sp.l === "string" ? sp.l : lists[0]?.slug;

  return (
    <div className="desk:grid desk:grid-cols-[minmax(320px,420px)_1fr] desk:gap-8">
      <section aria-labelledby="my-lists">
        <h1 id="my-lists" className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Your lists</h1>
        <Link href="/search" className="mt-4 flex min-h-12 items-center gap-2 rounded-tabs border border-cl bg-card px-3.5 text-mut desk:hidden">
          <MagnifyingGlass size={20} aria-hidden />Place, list or race track
        </Link>
        {!user && (
          <p className="mt-3 text-sm text-mut">
            <Link href="/login" className="font-medium text-acc">Sign in</Link> to keep what you tick.
          </p>
        )}
        {lists.length === 0 ? (
          <p className="mt-5 rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">
            Lists you follow stand here. <Link href="/explore" className="font-medium text-acc">Find one in Explore</Link>.
          </p>
        ) : (
          <ul className="mt-5 overflow-hidden rounded-card border border-cl bg-card">
            {lists.map((l) => {
              const on = pick === l.slug;
              const inner = (
                <>
                  <CategoryTile categoryKey={l.categoryKey} look={l.look} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium">{l.name}</span>
                    <span className="mt-1.5 hidden desk:block"><Suspense fallback={<Bar done={0} total={0} />}><Counted id={l.id} counts={counts} as="bar" /></Suspense></span>
                  </span>
                  <Suspense fallback={<CountSoon />}><Counted id={l.id} counts={counts} as="count" /></Suspense>
                </>
              );
              return (
                <li key={l.id} className="border-b border-line last:border-b-0">
                  <Link href={`/l/${l.slug}`} className="flex min-h-[62px] items-center gap-3.5 px-4 desk:hidden">
                    <CategoryTile categoryKey={l.categoryKey} look={l.look} />
                    <span className="min-w-0 flex-1 truncate text-base font-medium">{l.name}</span>
                    <Suspense fallback={<><CountSoon /><Ring done={0} total={0} categoryKey={l.categoryKey} look={l.look} size={36} /></>}>
                      <Counted id={l.id} counts={counts} as="count" />
                      <Counted id={l.id} counts={counts} as="ring" categoryKey={l.categoryKey} look={l.look} />
                    </Suspense>
                  </Link>
                  <Link href={`/?l=${l.slug}`} scroll={false} aria-current={on ? "true" : undefined}
                    className={`hidden min-h-[62px] items-center gap-3.5 px-4 desk:flex ${on ? "bg-tint/50" : "hover:bg-bg"}`}>
                    {inner}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <Link href="/make" className="mt-3 flex min-h-14 items-center gap-3.5 rounded-card px-4 font-medium text-acc hover:bg-card">
          <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile border border-dashed border-ring"><Plus size={18} weight="bold" /></span>Make a list
        </Link>
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone ? (
          <Suspense key={pick} fallback={<HomeSkeleton />}><ChosenList slug={pick} sp={sp} /></Suspense>
        ) : null}
      </section>
    </div>
  );
}

/** One count of a list. The names stand there already; the numbers come in when they are counted. */
async function Counted({ id, counts, as, categoryKey = null, look }: {
  id: string; counts: Promise<Counts>; as: "bar" | "count" | "ring"; categoryKey?: string | null; look?: ListLook;
}) {
  const c = (await counts).get(id) ?? { done: 0, total: 0 };
  return as === "bar" ? <Bar {...c} /> : as === "count" ? <Count {...c} /> : <Ring {...c} categoryKey={categoryKey} look={look} size={36} />;
}

const CountSoon = () => <span aria-hidden className="h-4 w-14 animate-pulse rounded-full bg-off" />;

/** The list chosen on a computer. Streams on its own so the left half shows at once. */
async function ChosenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
