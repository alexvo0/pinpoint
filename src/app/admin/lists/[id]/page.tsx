import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getHeadings } from "@/lib/own-lists-data";
import { getAdminList, getCategories, getDoubles, getListThemes, getOrganisations, getThemes, PAGE } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ListDetails, ListHead, ListRows } from "@/components/admin/list-editor";
import { Doubles } from "@/components/admin/doubles";
import { QuerySearch } from "@/components/admin/query-search";
import { Chips, Pager } from "@/components/admin/paging";
import { Card } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Edit list" };

export default function EditListPage({ params, searchParams }: PageProps<"/admin/lists/[id]">) {
  return <AdminPage load={async () => {
    const [{ id }, sp] = await Promise.all([params, searchParams]);
    if (!/^\d{1,18}$/.test(id)) notFound();
    const q = typeof sp.q === "string" && sp.q.trim() ? sp.q : null;
    const filter = ["off", "no_place", "new"].find((f) => f === sp.f) ?? "all";
    const page = Math.max(0, Number(sp.p) || 0);
    const [list, categories, headings, orgs, themes, ownThemes] = await Promise.all([getAdminList(id, q, filter, page), getCategories(), getHeadings(), getOrganisations(), getThemes(), getListThemes(id)]);
    if (!list) notFound();
    const base = `/admin/lists/${id}`;
    const chips = [["all", "On the list"], ...(list.new ? [["new", `New ${list.new}`]] : []), ...(list.no_place ? [["no_place", `Without a place ${list.no_place}`]] : []),
      ...(list.off || filter === "off" ? [["off", `Taken off ${list.off}`]] : [])] as [string, string][];
    return (
      <>
        <ListHead list={list} />
        <div className="grid items-start gap-5 desk:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            <ListRows list={list} filter={filter} offset={page * PAGE} tools={
              <>
                {(list.things > 12 || q) && <QuerySearch label="Find on this list" />}
                {chips.length > 1 && <Chips base={base} keep={{ q }} name="f" items={chips} on={filter} />}
              </>
            } />
            <Pager base={base} keep={{ q, f: filter === "all" ? null : filter }} page={page} size={PAGE} total={list.found} />
          </div>
          <div className="grid gap-5">
            <ListDetails key={JSON.stringify([list.name, list.description, list.words, list.default_order, list.tick_word, list.follow_mode, list.show_total, list.part_of_id, list.bigger, list.famous, list.said_as, list.short_name, list.yearly, list.follow_parts, list.type, list.under, list.yours_first, list.maker_org_id, list.based_on_org_id, list.based_on_note, list.based_on_url, ownThemes])}
              list={list} categories={categories} headings={headings} orgs={orgs} themes={themes} ownThemes={ownThemes} />
            <Suspense fallback={<Card className="h-24 animate-pulse" />}><Checks id={id} noPlace={list.no_place} /></Suspense>
          </div>
        </div>
      </>
    );
  }} />;
}

async function Checks({ id, noPlace }: { id: string; noPlace: number }) {
  return <Doubles doubles={await getDoubles(id)} noPlace={noPlace} listId={id} />;
}
