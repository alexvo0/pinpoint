import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { getLists, PAGE } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { QuerySearch } from "@/components/admin/query-search";
import { Card, ListState, Pill, primary } from "@/components/admin/ui";
import { Chips, Pager } from "@/components/admin/paging";
import { CategoryTile } from "@/components/icon";
import { catalogueName } from "@/lib/categories";
import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Lists" };
const FILTERS = [["all", "All"], ["catalogues", "Catalogues"], ["live", "Live"], ["offline", "Drafts"], ["waiting", "Waiting for you"], ["people", "Made by people"]] as const;

export default function ListsPage({ searchParams }: PageProps<"/admin/lists">) {
  return <AdminPage load={async () => {
    const sp = await searchParams;
    const q = typeof sp.q === "string" && sp.q.trim() ? sp.q : null;
    const filter = FILTERS.find(([k]) => k === sp.f)?.[0] ?? "all";
    const page = Math.max(0, Number(sp.p) || 0);
    const { total, rows } = await getLists(q, filter, page);
    const keep = { q, f: filter === "all" ? null : filter };
    return (
      <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Lists</h1>
          <Link href="/admin/lists/new" className={primary}><Plus size={18} weight="bold" aria-hidden />New list</Link>
        </div>
        <QuerySearch label="Find a list" />
        <Chips base="/admin/lists" keep={{ q }} name="f" items={FILTERS} on={filter} />
        <Card className="overflow-hidden">
          <ul>
            {rows.map((l) => (
              <li key={l.id} className="border-b border-line last:border-b-0">
                <Link href={`/admin/lists/${l.id}`} className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-bg sm:flex-nowrap">
                  <CategoryTile categoryKey={l.type} />
                  <span className="min-w-0 flex-[1_1_70%] sm:flex-1">
                    <span className="block truncate font-medium">{l.yours_first ? catalogueName(l.type, l.name) : l.name}</span>
                    <span className="block text-sm text-mut">
                      {l.yours_first && (catalogueName(l.type, l.name) === l.name ? "Catalogue, " : `Catalogue, followed as ${l.name}, `)}{l.things.toLocaleString("en")} things, by {l.by ?? APP_NAME}{l.imported ? ", imported" : ""}{l.followers ? `, ${l.followers} following` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5 pl-[52px] sm:shrink-0 sm:pl-0">
                    {l.no_place > 0 && <Pill tone="amber">{l.no_place} without a place</Pill>}
                    <ListState live={l.live} review={l.review} />
                  </span>
                </Link>
              </li>
            ))}
            {!rows.length && <li className="px-4 py-10 text-center text-mut">No lists here.</li>}
          </ul>
        </Card>
        <Pager base="/admin/lists" keep={keep} page={page} size={PAGE} total={total} />
      </>
    );
  }} />;
}
