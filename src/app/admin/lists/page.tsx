import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { getLists, getLone, getMissed, getPopular, getStartLists, PAGE } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { LoneLists } from "@/components/admin/lone-lists";
import { PopularEdit } from "@/components/admin/popular-edit";
import { StartEdit } from "@/components/admin/start-edit";
import { QuerySearch } from "@/components/admin/query-search";
import { Card, ListState, Pill, primary } from "@/components/admin/ui";
import { Chips, Pager } from "@/components/admin/paging";
import { When } from "@/components/admin/when";
import { CategoryTile } from "@/components/icon";
import { catalogueName } from "@/lib/categories";
import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Lists" };
const FILTERS = [["all", "All"], ["catalogues", "Catalogues"], ["live", "Live"], ["offline", "Drafts"], ["waiting", "Waiting for you"], ["people", "Made by people"], ["popular", "Popular in Explore"], ["start", "When signing up"], ["alone", "Without a catalogue"], ["missed", "Searched, not found"]] as const;

export default function ListsPage({ searchParams }: PageProps<"/admin/lists">) {
  return <AdminPage load={async () => {
    const sp = await searchParams;
    const q = typeof sp.q === "string" && sp.q.trim() ? sp.q : null;
    const filter = FILTERS.find(([k]) => k === sp.f)?.[0] ?? "all";
    const page = Math.max(0, Number(sp.p) || 0);
    const missed = filter === "missed" ? await getMissed() : null;
    const popular = filter === "popular" ? await getPopular() : null;
    const start = filter === "start" ? await getStartLists() : null;
    const alone = filter === "alone" ? await getLone() : null;
    const { total, rows } = missed || popular || start || alone ? { total: 0, rows: [] } : await getLists(q, filter, page);
    const keep = { q, f: filter === "all" ? null : filter };
    return (
      <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Lists</h1>
          <Link href="/admin/lists/new" className={primary}><Plus size={18} weight="bold" aria-hidden />New list</Link>
        </div>
        {!missed && !popular && !start && !alone && <QuerySearch label="Find a list" />}
        <Chips base="/admin/lists" keep={{ q }} name="f" items={FILTERS} on={filter} />
        {missed ? <Missed rows={missed} /> : popular ? <PopularEdit lists={popular} /> : start ? <StartEdit themes={start} on={typeof sp.t === "string" ? sp.t : null} /> : alone ? <LoneLists lists={alone} /> : <Card className="overflow-hidden">
          <ul>
            {rows.map((l) => (
              <li key={l.id} className="border-b border-line last:border-b-0">
                <Link href={`/admin/lists/${l.id}`} className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-bg sm:flex-nowrap">
                  <CategoryTile categoryKey={l.type} />
                  <span className="min-w-0 flex-[1_1_70%] sm:flex-1">
                    <span className="block truncate font-medium">{l.yours_first ? catalogueName(l.type, l.name) : l.name}</span>
                    <span className="block text-sm text-mut">
                      {l.yours_first && (catalogueName(l.type, l.name) === l.name ? "Catalogue, " : `Catalogue, followed as ${l.name}, `)}{l.things.toLocaleString("en")} things{l.names ? `, ${l.names.toLocaleString("en")} to search` : ""}, by {l.by ?? APP_NAME}{l.imported ? ", imported" : ""}{l.followers ? `, ${l.followers} following` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5 pl-[52px] sm:shrink-0 sm:pl-0">
                    {l.no_place > 0 && <Pill tone="amber">{l.no_place} without a place</Pill>}
                    {/* Live is how nearly all are, so only the rest say something. */}
                    {(!l.live || ["waiting", "declined", "unchecked"].includes(l.review)) && <ListState live={l.live} review={l.review} />}
                  </span>
                </Link>
              </li>
            ))}
            {!rows.length && <li className="px-4 py-10 text-center text-mut">No lists here.</li>}
          </ul>
        </Card>}
        <Pager base="/admin/lists" keep={keep} page={page} size={PAGE} total={total} />
      </>
    );
  }} />;
}

/** What people look for and we don't have: an idea for a list, or a name that search should know. */
function Missed({ rows }: { rows: Awaited<ReturnType<typeof getMissed>> }) {
  return (
    <>
      <p className="mb-3 max-w-[64ch] text-mut">Words that found nothing, once two people typed the same. Who they are isn&rsquo;t kept. They go after 90 days.</p>
      <Card className="overflow-hidden">
        <ul>
          {rows.map((m) => (
            <li key={m.words} className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{m.words}</span>
              <span className="shrink-0 text-right text-sm text-mut">{m.people} people<span className="block"><When at={m.at} /></span></span>
            </li>
          ))}
          {!rows.length && <li className="px-4 py-10 text-center text-mut">Nothing yet.</li>}
        </ul>
      </Card>
    </>
  );
}
