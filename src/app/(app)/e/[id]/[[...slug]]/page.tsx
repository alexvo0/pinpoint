import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getEntity, getThingHead, getThingName, type ThingHead } from "@/lib/data";
import { LoadingRows } from "@/components/loading";
import { category, hueVars, listLook } from "@/lib/categories";
import { BackButton } from "@/components/back-button";
import { LogButton, WayButton } from "@/components/log-button";
import { MyLogs } from "@/components/my-logs";
import { CountsFor } from "@/components/counts-for";
import { AboutThing } from "@/components/about-thing";
import { ThingFriends } from "@/components/thing-friends";
import { BigIcon, EntityRound, PhotoBackdrop } from "@/components/entity-round";
import { hasPhoto } from "@/lib/images";
import { CategoryIcon } from "@/components/icon";
import { EntityThroughLine } from "@/components/through";
import { ShareThing, ThingMenu } from "@/components/thing-menu";
import { StillMap } from "@/components/list-map";
import { PlaceMap } from "@/components/map/place-map";
import { OwnPhotos } from "@/components/own-photos";
import { SpottedLog } from "@/components/spotted-log";
import { KeptPage, LastPage } from "@/components/last-page";

export async function generateMetadata({ params }: PageProps<"/e/[id]/[[...slug]]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return { title: "Not found" };
  return { title: (await getThingName(id)) ?? "Not found" };
}

export default function EntityPage({ params }: PageProps<"/e/[id]/[[...slug]]">) {
  return (
    <main data-own-hue className="px-4 pt-6 desk:px-0 desk:pt-0">
      <Suspense fallback={<LastPage><div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" /></LastPage>}>
        <Soon params={params} />
      </Suspense>
    </main>
  );
}

/** First what it is, which is known soonest. Your own logs and what it counts for follow, unless this page was seen on this device before. */
async function Soon({ params }: { params: PageProps<"/e/[id]/[[...slug]]">["params"] }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  // The rest is asked for in the same trip.
  void getEntity(id).catch(() => {});
  const head = await getThingHead(id);
  if (!head) notFound();
  return (
    <Suspense fallback={<LastPage><article><Head e={head}><span aria-hidden className="h-11 w-32 rounded-full bg-card/60" /></Head><LoadingRows rows={3} className={`mt-6 ${IN}`} /></article></LastPage>}>
      <KeptPage><EntityContent params={params} /></KeptPage>
    </Suspense>
  );
}

/** What stands below the coloured top on a computer, and the words in it: never wider than reads well. */
const IN = "desk:mx-auto desk:max-w-[1240px] desk:px-8 wide:px-10";

/** The top of the page: what it is, where, and its photo. On a computer it runs along the whole sheet, with the photo at the right. */
function Head({ e, menu, children }: { e: ThingHead; menu?: ReactNode; /** What you can do with it. */ children: ReactNode }) {
  const v = hueVars(listLook(e.categoryKey, e.look).hue), photo = hasPhoto(e.image);
  return (
    <div className="relative -mx-4 -mt-6 overflow-hidden rounded-b-map px-4 pb-6 pt-5 desk:mx-0 desk:mt-0 desk:rounded-b-none desk:rounded-t-[24px] desk:px-0 desk:pb-9 desk:pt-9" style={{ background: v.tint }}>
      {photo ? <PhotoBackdrop image={e.image!} name={e.name} /> : <BigIcon image={e.image} categoryKey={e.categoryKey} look={e.look} deep={v.deep} />}
      <div className={`relative ${photo ? "pointer-events-none" : ""} ${IN}`}>
      <div className="pointer-events-none relative z-10 flex min-h-9 items-center justify-between gap-3 desk:hidden">
        <BackButton className={`pointer-events-auto -my-1 ${photo ? "bg-card/90! backdrop-blur" : ""}`} />
        <span className={`pointer-events-auto -my-1 ml-auto ${photo ? "rounded-full bg-card/90 backdrop-blur [&>div]:m-0" : ""}`} style={{ color: v.deep }}>{menu}</span>
      </div>
      <div className={`relative flex items-center gap-4 ${photo ? "photo-head pointer-events-none" : "mt-10 desk:mt-0"}`}>
        {photo && <span className="contents desk:hidden"><EntityRound categoryKey={e.categoryKey} /></span>}
        <div className="min-w-0 flex-1 desk:max-w-[62%]">
          <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold desk:mb-7 desk:text-[15px]" style={{ color: v.deep }}><CategoryIcon name={listLook(e.categoryKey, e.look).icon} size={16} />{e.categoryName ?? category(e.categoryKey).label}</p>
          <h1 className="font-display text-[32px] font-bold leading-[1.05] desk:text-[46px] wide:text-[52px] tracking-[-0.03em] [overflow-wrap:anywhere]">{e.name}</h1>
          {e.facts.length > 0 && <p className="mt-2 text-sm font-medium desk:mt-3.5 desk:text-[15px]" style={{ color: v.deep }}>{e.facts.join("\u00a0· ").replaceAll("–", "\u2060–\u2060")}</p>}
          {e.closed && <p className="mt-2 inline-block rounded-full bg-card/80 px-2.5 py-1 text-sm font-medium text-mut">{e.closed}</p>}
        </div>
      </div>
      {e.summary && <p className="relative mt-2 text-sm text-mut desk:max-w-[62%] desk:text-[15px]">{e.summary.charAt(0).toUpperCase() + e.summary.slice(1)}</p>}
      <div className="pointer-events-auto relative mt-5 flex w-fit flex-wrap items-center gap-2 desk:mt-7 desk:gap-2.5">
        {children}
      </div>
      </div>
    </div>
  );
}

async function EntityContent({ params }: { params: PageProps<"/e/[id]/[[...slug]]">["params"] }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const e = await getEntity(id);
  if (!e) notFound();
  const logged = e.logs.some((l) => l.status === "logged");
  const wish = e.logs.find((l) => l.status === "wishlisted"), beside = !!(e.spot && e.map) || e.about.length > 0;

  return (
    <article>
      <Head e={e} menu={<ThingMenu entityId={e.id} name={e.name} signedIn={e.signedIn} mine={e.mine} />}>
          <Suspense>
            <LogButton entityId={e.id} name={e.name} logged={logged} wished={!!wish} hidden={wish?.private ?? false}
              through={e.through} doneLabel={e.statusLabels.logged ?? "Done"} wishLabel={e.statusLabels.wishlisted ?? "For later"} signedIn={e.signedIn} />
          </Suspense>
          {e.way && <WayButton key={e.way.key} entityId={e.id} name={e.name} way={e.way.key} on={e.way.on} />}
          <ShareThing name={e.name} />
      </Head>

      <div className={`${IN} ${beside ? "desk:grid desk:grid-cols-2 desk:items-start desk:gap-x-8 wide:gap-x-12" : ""} desk:mt-3`}>
      <div className="min-w-0">

      {e.signedIn && (
        <Suspense>
          <MyLogs key={e.id} entityId={e.id} name={e.name} fields={e.fields} statusLabels={e.statusLabels} repeatable={e.repeatable} logs={e.logs}
            currency={e.currency} asks={e.asks} />
        </Suspense>
      )}

      {e.way?.key === "spotted" && <SpottedLog key={`spotted ${e.id}`} entityId={e.id} name={e.name} fields={e.fields} log={e.way.log} photos={e.photos.length} />}

      {e.signedIn && (logged || !!e.way?.log || e.photos.length > 0) && (
        <OwnPhotos photos={e.photos} name={e.name}
          to={e.logs.find((l) => l.status === "logged")?.id ?? (e.way?.key === "spotted" && e.way.log ? { entity: e.id, way: "spotted" } : null)} />
      )}

      <EntityThroughLine key={e.id} entityId={e.id} name={e.name} via={e.via} show={!!e.via} />

      <CountsFor entityId={e.id} signedIn={e.signedIn} lists={e.counts} />

      {beside ? null : <ThingFriends friends={e.friends} label={e.statusLabels.logged} />}
      </div>
      <div className="flex min-w-0 flex-col">
      <AboutThing rows={e.about} end={<ThingMenu entityId={e.id} name={e.name} signedIn={e.signedIn} mine={e.mine} link />} />

      {beside && <ThingFriends friends={e.friends} label={e.statusLabels.logged} />}

      {e.spot && e.map && (
        <section className="mt-6 desk:order-first" aria-label="On the map">
          <PlaceMap at={e.spot} name={e.name} done={e.logs.some((l) => l.status === "logged")}><StillMap map={e.map} label={e.name} /></PlaceMap>
        </section>
      )}
      </div>
      </div>
    </article>
  );
}
