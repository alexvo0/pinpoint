import Link from "next/link";
import { Missed } from "@/components/explore/missed";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import { type SearchHit, type SearchList, type search } from "@/lib/data";
import { category, plural, headingOf } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { ListName } from "@/components/list-name";
import { CountRing, OfTotal } from "@/components/progress";
import { FollowRow } from "@/components/follow-plus";
import { sizeText } from "@/lib/explore";
import { Tick } from "@/components/tick";
import { branchOf, FitName } from "@/components/fit-name";
import { Flag } from "@/components/flag";

/** Branches (McDonald's) fold into one last row with their number; a tap shows them. */
const BRANCHES = new Set(["mcdonalds"]);

function ThingRow({ t }: { t: SearchHit }) {
  const { name, address } = t.called ? { name: t.called.title, address: t.called.line } : branchOf(t.type, t.name);
  return (
    <li className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
      <CategoryTile categoryKey={t.type} size={32} />
      <Link href={`/e/${t.id}/${t.slug}`} className="min-w-0 flex-1 py-2.5">
        <FitName name={name} />
        <span className="mt-0.5 flex items-center gap-1.5 text-sm text-mut">
          {t.type !== "country" && <Flag code={t.country} size={16} />}{address ?? category(t.type).label}{t.area && ` \u00b7 ${t.area}`}{t.way && ` \u00b7 ${t.way[0].toUpperCase()}${t.way.slice(1)}`}
        </span>
      </Link>
      <Tick entityId={t.id} done={t.done} logged={t.logged} name={t.called?.title ?? t.name} way={t.way} />
    </li>
  );
}

/** The one you most likely mean, large and on top. */
function Best({ t }: { t: SearchHit }) {
  return (
    <section aria-label="Best result" className="mt-4 flex items-center gap-3.5 rounded-card border border-edge bg-card p-4">
      <Link href={`/e/${t.id}/${t.slug}`} className="flex min-w-0 flex-1 items-center gap-3.5">
        <CategoryTile categoryKey={t.type} size={56} />
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[22px] font-semibold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere]">{t.called?.title ?? t.name}</span>
          <span className="mt-1 flex items-center gap-1.5 text-sm text-mut">{t.type !== "country" && <Flag code={t.country} size={16} />}{t.called?.line ?? category(t.type).label}{t.area && ` \u00b7 ${t.area}`}{t.way && ` \u00b7 ${t.way[0].toUpperCase()}${t.way.slice(1)}`}</span>
        </span>
      </Link>
      <Tick entityId={t.id} done={t.done} logged={t.logged} name={t.called?.title ?? t.name} way={t.way} />
    </section>
  );
}

/** What a search found: categories to narrow it down, the best one, lists, then things. */
export function SearchResults({ q, cat, found, href, pick }: {
  q: string; cat: string | null; found: Awaited<ReturnType<typeof search>>; href: (cat: string | null) => string;
  /** On a computer a list opens beside the results. */ pick: { chosen: string | null; href: (l: SearchList) => string };
}) {
  const { best, things, lists, categories, close, failed } = found;
  const single = things.filter((t) => !BRANCHES.has(t.type)), branches = things.filter((t) => BRANCHES.has(t.type));
  const chip = (on: boolean) => `tap-tall inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-medium ${on ? "bg-ink text-bg" : "border border-edge bg-pill text-ink"}`;
  const line = (l: SearchList) => { const name = sizeText(l, place(l)?.name); return name ? { id: l.key, name, code: place(l)?.code ?? null } : null; };
  const place = (l: SearchList) => (l.part?.own ? null : l.part ?? (l.scope ? { ...l.scope, id: l.id } : null));
  // What you follow shows how far you are; anything else how large it is, with a plus to follow it, as in Explore.
  const inside = (l: SearchList) => (
    <>
      <CategoryTile categoryKey={l.categoryKey} look={l.look} size={32} mark={l.mark} />
      <span className="min-w-0 flex-1 py-2">
        {l.mine ? <ListName name={l.name} part={place(l)} total={<OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} word={l.word} />} />
          : <ListName name={l.name} part={line(l)} />}
      </span>
      {l.mine && <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />}
    </>
  );
  const links = (l: SearchList, pad: string) => (
    <>
      <Link href={l.href} className={`flex min-h-[58px] min-w-0 flex-1 items-center gap-3 ${pad} desk:hidden`}>{inside(l)}</Link>
      <Link href={pick.href(l)} scroll={false} aria-current={pick.chosen === l.key ? "true" : undefined} className={`hidden min-h-[58px] min-w-0 flex-1 items-center gap-3 ${pad} desk:flex`}>{inside(l)}</Link>
    </>
  );
  return (
    <>
      {(categories.length > 1 || cat) && (
        <div role="group" aria-label="Category" className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:mt-0 desk:flex-wrap desk:px-0">
          <Link replace href={href(null)} aria-current={!cat ? "true" : undefined} className={chip(!cat)}>Everything</Link>
          {(cat && !categories.includes(cat) ? [cat, ...categories] : categories).map((k) => (
            <Link key={k} replace href={href(k)} aria-current={cat === k ? "true" : undefined} className={chip(cat === k)}>{headingOf(k)}</Link>
          ))}
        </div>
      )}
      {!failed && !cat && (close || (!best && !things.length && !lists.length)) && <Missed q={q.trim()} />}
      {close && (
        <p role="status" className="mt-5 px-1 text-[15px] [overflow-wrap:anywhere]">
          Nothing is called &ldquo;{q.trim()}&rdquo;. <span className="text-mut">Did you mean one of these?</span>
        </p>
      )}
      {best && <Best t={best} />}
      {lists.length > 0 && !cat && (
        <section className="mt-5" aria-labelledby="s-lists">
          <h2 id="s-lists" className="mb-2 heading">Lists</h2>
          <ul className="overflow-hidden rounded-card border border-edge bg-card">
            {lists.map((l) => {
              const on = pick.chosen === l.key ? "desk:bg-tint" : "";
              return l.can && !l.mine
                ? <FollowRow key={l.key} listId={l.id} part={l.part?.id} name={l.part && !l.part.own ? `${l.name} in ${l.part.name}` : l.name} long={!l.part && !l.catalogue && l.total > 4000} stay className={on}>{links(l, "")}</FollowRow>
                : <li key={l.key} className={`border-b border-line last:border-b-0 hover:bg-bg ${on}`}>{links(l, "px-4")}</li>;
            })}
          </ul>
        </section>
      )}
      {/* "mcdonalds france" finds a part of a list and no thing: that is an answer, not a miss. */}
      {(things.length > 0 || (!close && lists.length === 0 && !best)) && <section className="mt-5" aria-labelledby="s-things">
        <h2 id="s-things" className="mb-2 heading">
          {things.length ? `${things.length}${things.length === 40 ? "+" : ""} ${plural(cat, things.length)}` : "Things"}
        </h2>
        {failed ? (
          <p className="rounded-card border border-edge bg-card px-4 py-6 text-center text-sm text-mut">Search didn&apos;t answer in time. Try again.</p>
        ) : things.length ? (
          <ul className="overflow-hidden rounded-card border border-edge bg-card">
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
          <p className="rounded-card border border-edge bg-card px-4 py-6 text-center text-sm text-mut">
            Nothing found for &ldquo;{q}&rdquo;. You can add it to <Link href="/make" className="font-medium text-acc">a list of your own</Link>.
          </p>
        )}
      </section>}
    </>
  );
}
