import { Suspense } from "react";
import Link from "next/link";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { getFollowedLists, getList, getUser, listOpts } from "@/lib/data";
import { CategoryTile } from "@/components/icon";
import { Bar, Count, Ring } from "@/components/progress";
import { ListName } from "@/components/list-name";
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
  const [user, lists, sp] = await Promise.all([getUser(), getFollowedLists(), searchParams]);
  // The address says which list and part; without it, the first row.
  const asked = typeof sp.l === "string";
  const pick = asked ? (sp.l as string) : lists[0]?.slug;
  const part = asked ? (typeof sp.part === "string" ? sp.part : null) : lists[0]?.part?.id ?? null;
  // A part you look at but don't follow lights the row of its list.
  const rowOf = (p: string | null) => lists.find((l) => l.slug === pick && (l.part?.id ?? null) === p);
  const lit = (rowOf(part) ?? rowOf(null))?.key;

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
              const on = lit === l.key;
              const inner = (
                <>
                  <CategoryTile categoryKey={l.categoryKey} />
                  <span className="min-w-0 flex-1">
                    <ListName name={l.name} part={l.part} />
                    <span className="mt-1.5 hidden desk:block"><Bar done={l.done} total={l.total} /></span>
                  </span>
                  <Count done={l.done} total={l.total} />
                </>
              );
              return (
                <li key={l.key} className="border-b border-line last:border-b-0">
                  <Link href={l.href} className="flex min-h-[62px] items-center gap-3.5 px-4 desk:hidden">
                    <CategoryTile categoryKey={l.categoryKey} />
                    <span className="min-w-0 flex-1"><ListName name={l.name} part={l.part} /></span>
                    <Count done={l.done} total={l.total} />
                    <Ring done={l.done} total={l.total} categoryKey={l.categoryKey} size={36} />
                  </Link>
                  <Link href={`/?l=${l.slug}${l.part ? `&part=${l.part.id}` : ""}`} scroll={false} aria-current={on ? "true" : undefined}
                    className={`hidden min-h-[62px] items-center py-2.5 gap-3.5 px-4 desk:flex ${on ? "bg-tint/50" : "hover:bg-bg"}`}>
                    {inner}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick ? (
          <Suspense key={pick} fallback={<HomeSkeleton />}><ChosenList slug={pick} sp={{ ...sp, part: part ?? undefined }} /></Suspense>
        ) : null}
      </section>
    </div>
  );
}

/** The list chosen on a computer. Streams on its own so the left half shows at once. */
async function ChosenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
