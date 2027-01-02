import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getThemes } from "@/lib/admin";
import { getUser } from "@/lib/data";
import { getAddress, getCategoryOptions, getHeadings, getListChanges, getListIdeas, getListLinks, getListLook, getListSuggestions, getOwnList, getUnplaced, getVisual, OWN_PAGE } from "@/lib/own-lists-data";
import { EditFrame, EditSettings, EditThings, type Tab } from "@/components/make/edit-list";
import { EditAside } from "@/components/make/edit-aside";
import { SideColumn } from "@/components/home-side";
import { onPhone } from "@/lib/phone";
import { listPhoto, type OwnList, type Visual } from "@/lib/own-lists";
import { EditPeople } from "@/components/make/people";
import { getMyFriends } from "@/lib/profile";
import { QuerySearch } from "@/components/admin/query-search";
import { Beside } from "@/components/make/visit-panel";
import { Pager } from "@/components/admin/paging";

export const metadata: Metadata = { title: "Edit your list" };

export default function EditPage({ params, searchParams }: PageProps<"/make/[id]">) {
  return (
    <main data-split className="mx-auto max-w-3xl px-4 pt-6 desk:max-w-none desk:p-0">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60 desk:m-8" aria-label="Loading" />}><Edit params={params} searchParams={searchParams} /></Suspense>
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
  // A computer has the settings and the people beside the list, whatever tab a phone would show.
  const phone = await onPhone();
  const [list, about, people, look, visual, unplaced] = await Promise.all([getOwnList(id, q, page),
    tab === "settings" ? Promise.all([getCategoryOptions(), getHeadings(), getThemes(), getListLinks(id), getAddress(id)]) : null,
    tab === "people" ? Promise.all([getListSuggestions(id), getListLinks(id), getListIdeas(id), getListChanges(id), getMyFriends(), getCategoryOptions(), getHeadings(), getThemes()]) : null,
    tab === "things" || !phone ? getListLook(id) : null, getVisual(id), tab === "things" || !phone ? getUnplaced(id) : null]);
  if (!list) notFound();
  const things = (
    <>
      <EditThings list={list} unplaced={unplaced} look={look ?? {}} visual={visual} filtered={q !== null}
        tools={(list.things > 30 || q !== null) && <div className="mb-3"><QuerySearch label="Find on this list" /></div>} />
      <Pager base={`/make/${id}`} keep={{ q }} page={page} size={OWN_PAGE} total={q ? list.found : list.things} />
    </>
  );
  const maker = list.role === "maker";
  const other = about && maker ? <EditSettings list={list} people={about[3]?.people ?? []} options={about[0]} headings={about[1]} themes={about[2]} address={about[4]} visual={visual} />
    : people && maker ? <EditPeople list={list} opened={{ options: people[5], headings: people[6], themes: people[7], paid: !!visual?.paid }} suggested={people[0]} links={people[1]} ideas={people[2]} changes={people[3]} friends={people[4].friends} /> : null;
  const cover = list.guide && visual?.cover ? listPhoto(visual.cover.path, true) : null;
  return (
    <div className="desk:flex desk:min-h-[calc(100dvh-20px)]">
      <div className="min-w-0 flex-1 desk:-mb-10 desk:px-8 desk:pb-10 desk:pt-7 wider:px-10">
        <EditFrame key={id} list={list} tab={maker ? tab : "things"} cover={cover} path={list.public && !list.taken_down ? `/l/${list.slug}` : null}>
          {other && <div className="desk:hidden">{other}</div>}
          {(!other || !phone) && <div className={other ? "hidden desk:block" : ""}>{things}</div>}
        </EditFrame>
      </div>
      {!phone && <SideColumn><Beside />{maker && <Suspense fallback={<div className="h-72 animate-pulse rounded-[18px] bg-[var(--c0)]" />}><Settings id={id} list={list} visual={visual} /></Suspense>}</SideColumn>}
    </div>
  );
}

/** Comes after the list itself, so that one never waits for it. */
async function Settings({ id, list, visual }: { id: string; list: OwnList; visual: Visual | null }) {
  const [options, headings, themes, links, address, suggested, ideas, changes, friends] = await Promise.all([getCategoryOptions(), getHeadings(), getThemes(), getListLinks(id), getAddress(id), getListSuggestions(id), getListIdeas(id), getListChanges(id), getMyFriends()]);
  return <EditAside list={list} options={options} headings={headings} themes={themes} links={links} address={address} visual={visual} suggested={suggested} ideas={ideas} changes={changes} friends={friends.friends} />;
}
