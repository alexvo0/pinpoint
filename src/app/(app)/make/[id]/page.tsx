import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getThemes } from "@/lib/admin";
import { getUser } from "@/lib/data";
import { ShareBox } from "@/components/make/share-box";
import { getCategoryOptions, getHeadings, getListLinks, getListSuggestions, getOwnList, OWN_PAGE } from "@/lib/own-lists-data";
import { AddHead, EditDetails, EditHead, EditThings, Suggestions } from "@/components/make/edit-list";
import { QuerySearch } from "@/components/admin/query-search";
import { Beside } from "@/components/make/visit-panel";
import { Pager } from "@/components/admin/paging";

export const metadata: Metadata = { title: "Edit your list" };

export default function EditPage({ params, searchParams }: PageProps<"/make/[id]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Edit params={params} searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Edit({ params, searchParams }: Pick<PageProps<"/make/[id]">, "params" | "searchParams">) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, getUser()]);
  if (!/^\d{1,18}$/.test(id)) notFound();
  if (!user) redirect(`/login?next=/make/${id}`);
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.slice(0, 80) : null;
  const page = Math.min(1000, Math.max(0, Math.floor(Number(sp.p)) || 0));
  const [list, options, headings, themes, suggested, links] = await Promise.all([getOwnList(id, q, page), getCategoryOptions(), getHeadings(), getThemes(), getListSuggestions(id), getListLinks(id)]);
  if (!list) notFound();
  const things = (
    <>
      <EditThings list={list} options={options} filtered={q !== null}
        tools={(list.things > 30 || q !== null) && <div className="mb-3"><QuerySearch label="Find on this list" /></div>} />
      <Pager base={`/make/${id}`} keep={{ q }} page={page} size={OWN_PAGE} total={q ? list.found : list.things} />
    </>
  );
  if (list.role === "adder") return <div className="mx-auto max-w-2xl"><AddHead list={list} />{things}</div>;
  return (
    <>
      <EditHead list={list} />
      <div className="mt-6 grid items-start gap-6 desk:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <Suggestions items={suggested} />
          {things}
        </div>
        <div className="grid gap-5">
        <Beside />
        {links && !list.taken_down && <ShareBox listId={list.id} name={list.name} isPublic={list.public} links={links} />}
        <EditDetails key={`${list.category} ${list.name}`} list={list} options={options} headings={headings} themes={themes} />
        </div>
      </div>
    </>
  );
}
