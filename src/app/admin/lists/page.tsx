import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { getLists, getLone, getMissed, getNoPlace, getPopular, getStartLists, getThemes } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { LoneLists } from "@/components/admin/lone-lists";
import { PopularEdit } from "@/components/admin/popular-edit";
import { getSearchPage } from "@/lib/admin-search";
import { SearchEdit } from "@/components/admin/search-edit";
import { StartEdit } from "@/components/admin/start-edit";
import { ListsTable } from "@/components/admin/lists-table";
import { Card, primary } from "@/components/admin/ui";
import { Tabs } from "@/components/admin/paging";
import { When } from "@/components/admin/when";

export const metadata: Metadata = { title: "Lists" };
/** What else there is about lists, each a page of its own beside the lists themselves. */
const TABS = [["all", "All lists"], ["popular", "Popular in Explore"], ["start", "When signing up"], ["search", "Search"], ["alone", "Without a catalogue"], ["missed", "Searched, not found"]] as const;

export default function ListsPage({ searchParams }: PageProps<"/admin/lists">) {
  return <AdminPage load={async () => {
    const sp = await searchParams;
    const tab = TABS.find(([k]) => k === sp.f)?.[0] ?? "all";
    return (
      <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Lists</h1>
          <Link href="/admin/lists/new" className={primary}><Plus size={18} weight="bold" aria-hidden />New list</Link>
        </div>
        <Tabs label="Lists" items={TABS.map(([k, name]) => ({ key: k, name, href: k === "all" ? "/admin/lists" : `/admin/lists?f=${k}` }))} on={tab} />
        {tab === "missed" ? <Missed rows={await getMissed()} /> : tab === "popular" ? <PopularEdit lists={await getPopular()} /> : tab === "start" ? <StartEdit themes={await getStartLists()} on={typeof sp.t === "string" ? sp.t : null} />
          : tab === "search" ? <SearchPage q={typeof sp.q === "string" ? sp.q : ""} /> : tab === "alone" ? <LoneLists lists={await getLone()} /> : <All />}
      </>
    );
  }} />;
}
async function SearchPage({ q }: { q: string }) {
  const page = await getSearchPage(q);
  return <SearchEdit key={page.words} {...page} />;
}
async function All() {
  const noPlace = getNoPlace(), [lists, themes] = await Promise.all([getLists(), getThemes()]);
  return <ListsTable lists={lists} themes={themes} noPlace={noPlace} />;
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
