import { Suspense } from "react";
import Link from "next/link";
import { search, type SearchHit } from "@/lib/data";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import { category, plural } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { ListName } from "@/components/list-name";
import { Count } from "@/components/progress";
import { Tick } from "@/components/tick";
import { Flag } from "@/components/flag";
import { SearchBox } from "@/components/search-box";

export const metadata = { title: "Search" };

const BRANCHES = new Set(["mcdonalds"]);

function ThingRow({ t }: { t: SearchHit }) {
  return (
    <li className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
      <CategoryTile categoryKey={t.type} size={32} />
      <Link href={`/e/${t.id}/${t.slug}`} className="min-w-0 flex-1 py-2.5">
        <span className="line-clamp-2 font-medium">{t.name}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-sm text-mut">
          {t.type !== "country" && <Flag code={t.country} size={16} />}{category(t.type).label}
        </span>
      </Link>
      <Tick entityId={t.id} done={t.done} logged={t.logged} name={t.name} />
    </li>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
      <h1 className="sr-only">Search</h1>
      <Suspense fallback={<div className="h-12 rounded-tabs border border-cl bg-card" />}>
        <SearchContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SearchContent({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const cat = typeof sp.c === "string" ? sp.c : null;
  const { things, lists, categories, failed } = await search(q, cat);
  const single = things.filter((t) => !BRANCHES.has(t.type));
  const branches = things.filter((t) => BRANCHES.has(t.type));
  const href = (c: string | null) => {
    const p = new URLSearchParams({ q });
    if (c) p.set("c", c);
    return `/search?${p}`;
  };
  const chip = (on: boolean) => `inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-medium ${on ? "bg-ink text-bg" : "border border-cl bg-card text-ink"}`;

  return (
    <div>
      <SearchBox q={q} />
      {q.trim().length >= 2 && categories.length > 1 && (
        <div role="group" aria-label="Category" className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          <Link replace href={href(null)} aria-current={!cat ? "true" : undefined} className={chip(!cat)}>Everything</Link>
          {categories.map((k) => (
            <Link key={k} replace href={href(k)} aria-current={cat === k ? "true" : undefined} className={chip(cat === k)}>
              {category(k).label}
            </Link>
          ))}
        </div>
      )}

      {q.trim().length < 2 ? (
        <p className="mt-6 text-center text-sm text-mut">Find a place, a race track, a restaurant or a list.</p>
      ) : (
        <>
          {lists.length > 0 && !cat && (
            <section className="mt-5" aria-labelledby="s-lists">
              <h2 id="s-lists" className="mb-2 px-1 text-sm font-medium text-mut">Lists</h2>
              <ul className="overflow-hidden rounded-card border border-cl bg-card">
                {lists.map((l) => (
                  <li key={l.key} className="border-b border-line last:border-b-0">
                    <Link href={l.href} className="flex min-h-[58px] items-center gap-3 px-4 hover:bg-bg">
                      <CategoryTile categoryKey={l.categoryKey} look={l.look} size={32} mark={l.mark} />
                      <span className="min-w-0 flex-1 py-2"><ListName name={l.name} part={l.part} /></span>
                      <Count done={l.done} total={l.total} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* "mcdonalds france" finds a part of a list and no thing: that is an answer, not a miss. */}
          {(things.length > 0 || lists.length === 0) && <section className="mt-5" aria-labelledby="s-things">
            <h2 id="s-things" className="mb-2 px-1 text-sm font-medium text-mut">
              {things.length ? `${things.length}${things.length === 40 ? "+" : ""} ${plural(cat, things.length)}` : "Things"}
            </h2>
            {failed ? (
              <p className="rounded-card border border-cl bg-card px-4 py-6 text-center text-sm text-mut">Search didn&apos;t answer in time. Try again.</p>
            ) : things.length ? (
              <ul className="overflow-hidden rounded-card border border-cl bg-card">
                {single.map((t) => <ThingRow key={t.id} t={t} />)}
                {/* Branches (McDonald's) fold into one last row with their number; a tap shows them. */}
                {branches.length > 0 && (
                  <li className="border-b border-line last:border-b-0">
                    <details>
                      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 [&::-webkit-details-marker]:hidden">
                        <CategoryTile categoryKey={branches[0].type} size={32} />
                        <span className="min-w-0 flex-1 py-2.5">
                          <span className="block font-medium">{category(branches[0].type).label}</span>
                          <span className="block text-sm text-mut">{branches.length}{branches.length >= 30 ? "+" : ""} branches</span>
                        </span>
                        <CaretDown size={16} className="text-mut" aria-hidden />
                      </summary>
                      <ul className="border-t border-line">{branches.map((t) => <ThingRow key={t.id} t={t} />)}</ul>
                    </details>
                  </li>
                )}
              </ul>
            ) : (
              <p className="rounded-card border border-cl bg-card px-4 py-6 text-center text-sm text-mut">
                Nothing found for &ldquo;{q}&rdquo;. You can add it to <Link href="/make" className="font-medium text-acc">a list of your own</Link>.
              </p>
            )}
          </section>}
        </>
      )}
    </div>
  );
}
