import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getThemes } from "@/lib/admin";
import { getUser } from "@/lib/data";
import { getAddress, getCategoryOptions, getHeadings, getListChanges, getListIdeas, getListLinks, getListLook, getListSuggestions, getOwnList, getUnplaced, getVisual, OWN_PAGE } from "@/lib/own-lists-data";
import { EditFrame, EditSettings, EditThings, type Tab } from "@/components/make/edit-list";
import { EditPeople } from "@/components/make/people";
import { getMyFriends } from "@/lib/profile";
import { QuerySearch } from "@/components/admin/query-search";
import { Beside } from "@/components/make/visit-panel";
import { Pager } from "@/components/admin/paging";

export const metadata: Metadata = { title: "Edit your list" };

export default function EditPage({ params, searchParams }: PageProps<"/make/[id]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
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
  const tab: Tab = sp.tab === "settings" || sp.tab === "people" ? sp.tab : "things";
  const [list, about, people, look, visual, unplaced] = await Promise.all([getOwnList(id, q, page),
    tab === "settings" ? Promise.all([getCategoryOptions(), getHeadings(), getThemes(), getListLinks(id), getAddress(id)]) : null,
    tab === "people" ? Promise.all([getListSuggestions(id), getListLinks(id), getListIdeas(id), getListChanges(id), getMyFriends()]) : null,
    tab === "things" ? getListLook(id) : null, tab === "people" ? null : getVisual(id), tab === "things" ? getUnplaced(id) : null]);
  if (!list) notFound();
  const things = (
    <>
      <EditThings list={list} unplaced={unplaced} look={look ?? {}} visual={visual} filtered={q !== null}
        tools={(list.things > 30 || q !== null) && <div className="mb-3"><QuerySearch label="Find on this list" /></div>} />
      <Pager base={`/make/${id}`} keep={{ q }} page={page} size={OWN_PAGE} total={q ? list.found : list.things} />
    </>
  );
  const maker = list.role === "maker";
  return (
    <EditFrame key={id} list={list} tab={maker ? tab : "things"}>
      {about && maker ? <EditSettings list={list} people={about[3]?.people ?? []} options={about[0]} headings={about[1]} themes={about[2]} address={about[4]} visual={visual} />
        : people && maker ? <EditPeople list={list} suggested={people[0]} links={people[1]} ideas={people[2]} changes={people[3]} friends={people[4].friends} />
        : <div className="grid items-start desk:grid-cols-[minmax(0,1fr)_340px] desk:gap-6 desk:not-has-[#beside>*]:grid-cols-1"><div className="min-w-0">{things}</div><Beside /></div>}
    </EditFrame>
  );
}
