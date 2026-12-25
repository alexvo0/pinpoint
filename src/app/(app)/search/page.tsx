import { Suspense } from "react";
import Link from "next/link";
import { getSearchStart, search, type SearchHit } from "@/lib/data";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import { category, plural } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { ListName } from "@/components/list-name";
import { CountRing, OfTotal } from "@/components/progress";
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

/** The one you most likely mean, large and on top. */
function Best({ t }: { t: SearchHit }) {
  return (
    <section aria-label="Best result" className="mt-4 flex items-center gap-3.5 rounded-card border border-cl bg-card p-4">
      <Link href={`/e/${t.id}/${t.slug}`} className="flex min-w-0 flex-1 items-center gap-3.5">
        <CategoryTile categoryKey={t.type} size={56} />
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[22px] font-semibold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere]">{t.name}</span>
          <span className="mt-1 flex items-center gap-1.5 text-sm text-mut">{t.type !== "country" && <Flag code={t.country} size={16} />}{category(t.type).label}</span>
        </span>
      </Link>
      <Tick entityId={t.id} done={t.done} logged={t.logged} name={t.name} />
    </section>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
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
  const typed = q.trim().length >= 2;
  const [{ best, things, lists, categories, close, failed }, start] = await Promise.all([search(q, cat), typed ? null : getSearchStart(cat)]);
  const single = things.filter((t) => !BRANCHES.has(t.type));
  const branches = things.filter((t) => BRANCHES.has(t.type));
  const href = (c: string | null) => {
    const p = new URLSearchParams(q ? { q } : {});
    if (c) p.set("c", c);
    return p.size ? `/search?${p}` : "/search";
  };
  const chip = (on: boolean) => `tap-tall inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-medium ${on ? "bg-ink text-bg" : "border border-cl bg-card text-ink"}`;

  return (
    <div>
      <h1 className="sr-only">Search</h1>
      <SearchBox key={cat ?? ""} q={q} category={cat ? { key: cat, label: plural(cat, 2) } : null} />
      {(typed ? categories.length > 1 || cat : cat) && (
        <div role="group" aria-label="Category" className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          <Link replace href={href(null)} aria-current={!cat ? "true" : undefined} className={chip(!cat)}>Everything</Link>
          {(cat && !categories.includes(cat) ? [cat, ...categories] : categories).map((k) => (
            <Link key={k} replace href={href(k)} aria-current={cat === k ? "true" : undefined} className={chip(cat === k)}>
              {category(k).label}
            </Link>
          ))}
        </div>
      )}

      {start ? (
        cat ? (
          <section className="mt-4" aria-labelledby="c-lists">
            <h2 id="c-lists" className="mb-2 px-1 text-sm font-medium text-mut">Lists with {plural(cat, 2)}</h2>
            <ul className="overflow-hidden rounded-card border border-cl bg-card">
              {start.lists.map((l) => (
                <li key={l.id} className="border-b border-line last:border-b-0">
                  <Link href={`/l/${l.slug}`} className="flex min-h-[58px] items-center gap-3 px-4 hover:bg-bg">
                    <CategoryTile categoryKey={l.categoryKey} look={l.look} size={32} mark={l.mark} />
                    <span className="min-w-0 flex-1 py-2 font-medium leading-snug">{l.name}</span>
                    <span className="text-sm text-mut">{l.total.toLocaleString("en")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="mt-4" aria-labelledby="s-cats">
            <h2 id="s-cats" className="mb-2 px-1 text-sm font-medium text-mut">Look in one category</h2>
            <ul className="grid grid-cols-2 gap-2.5 desk:grid-cols-3">
              {start.categories.map((c) => (
                <li key={c.key}>
                  <Link href={href(c.key)} className="flex min-h-16 items-center gap-2.5 rounded-card border border-cl bg-card px-3 py-2">
                    <CategoryTile categoryKey={c.key} size={36} />
                    <span className="min-w-0 text-[15px] font-medium leading-tight first-letter:uppercase [overflow-wrap:anywhere]">{plural(c.key, 2)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      ) : (
        <>
          {close && (
            <p role="status" className="mt-5 px-1 text-[15px] [overflow-wrap:anywhere]">
              Nothing is called &ldquo;{q.trim()}&rdquo;. <span className="text-mut">Did you mean one of these?</span>
            </p>
          )}
          {best && <Best t={best} />}
          {lists.length > 0 && !cat && (
            <section className="mt-5" aria-labelledby="s-lists">
              <h2 id="s-lists" className="mb-2 px-1 text-sm font-medium text-mut">Lists</h2>
              <ul className="overflow-hidden rounded-card border border-cl bg-card">
                {lists.map((l) => (
                  <li key={l.key} className="border-b border-line last:border-b-0">
                    <Link href={l.href} className="flex min-h-[58px] items-center gap-3 px-4 hover:bg-bg">
                      <CategoryTile categoryKey={l.categoryKey} look={l.look} size={32} mark={l.mark} />
                      <span className="min-w-0 flex-1 py-2"><ListName name={l.name} part={l.part} scope={l.scope} total={<OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} />} /></span>
                      <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* "mcdonalds france" finds a part of a list and no thing: that is an answer, not a miss. */}
          {(things.length > 0 || (!close && lists.length === 0 && !best)) && <section className="mt-5" aria-labelledby="s-things">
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
