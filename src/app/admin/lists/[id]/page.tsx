import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getHeadings } from "@/lib/own-lists-data";
import { getAdminList, getCategories, getDoubles, getListThemes, getOrganisations, getThemes, PAGE } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ListDetails, ListHead, ListRows } from "@/components/admin/list-editor";
import { Doubles } from "@/components/admin/doubles";
import { QuerySearch } from "@/components/admin/query-search";
import { Chips, Pager, Tabs } from "@/components/admin/paging";
import { Card } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Edit list" };

export default function EditListPage({ params, searchParams }: PageProps<"/admin/lists/[id]">) {
  return <AdminPage load={async () => {
    const [{ id }, sp] = await Promise.all([params, searchParams]);
    if (!/^\d{1,18}$/.test(id)) notFound();
    const q = typeof sp.q === "string" && sp.q.trim() ? sp.q : null;
    const filter = ["off", "no_place", "new"].find((f) => f === sp.f) ?? "all";
    const page = Math.max(0, Number(sp.p) || 0);
    // A search or filter is about the things.
    const things = sp.tab === "things" || !!q || filter !== "all" || page > 0;
    const [list, categories, headings, orgs, themes, ownThemes] = await Promise.all([getAdminList(id, q, filter, page), getCategories(), getHeadings(), getOrganisations(), getThemes(), getListThemes(id)]);
    if (!list) notFound();
    const base = `/admin/lists/${id}`;
    const chips = [["all", "On the list"], ...(list.new ? [["new", `New ${list.new}`]] : []), ...(list.no_place ? [["no_place", `Without a place ${list.no_place}`]] : []),
      ...(list.off || filter === "off" ? [["off", `Taken off ${list.off}`]] : [])] as [string, string][];
    return (
      <>
        <ListHead list={list} />
        <Tabs label="About this list" on={things ? "things" : "settings"} items={[{ key: "settings", name: "Settings", href: base }, { key: "things", name: "What is on it", href: `${base}?tab=things`, n: list.things }]} />
        {things ? (
          <div className="max-w-[820px]">
            <ListRows list={list} filter={filter} offset={page * PAGE} tools={
              <>
                {(list.things > 12 || q) && <QuerySearch label="Find on this list" />}
                {chips.length > 1 && <Chips base={base} keep={{ q, tab: "things" }} name="f" items={chips} on={filter} />}
              </>
            } />
            <Pager base={base} keep={{ q, tab: "things", f: filter === "all" ? null : filter }} page={page} size={PAGE} total={list.found} />
          </div>
        ) : (
          <ListDetails key={JSON.stringify([{ ...list, rows: 0, things: 0, found: 0 }, ownThemes])} list={list} categories={categories} headings={headings} orgs={orgs} themes={themes} ownThemes={ownThemes}
            checks={<Suspense fallback={<Card className="h-24 animate-pulse" />}><Checks id={id} noPlace={list.no_place} /></Suspense>} />
        )}
      </>
    );
  }} />;
}

async function Checks({ id, noPlace }: { id: string; noPlace: number }) {
  return <Doubles doubles={await getDoubles(id)} noPlace={noPlace} listId={id} />;
}
