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
import { ThingMenu } from "@/components/thing-menu";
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
    <main data-own-hue className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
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
    <Suspense fallback={<LastPage><article><Head e={head}><span aria-hidden className="h-11 w-32 rounded-full bg-card/60" /></Head><LoadingRows rows={3} className="mt-6" /></article></LastPage>}>
      <KeptPage><EntityContent params={params} /></KeptPage>
    </Suspense>
  );
}

/** The top of the page: what it is, where, and its photo. */
function Head({ e, menu, children }: { e: ThingHead; menu?: ReactNode; /** What you can do with it. */ children: ReactNode }) {
  const v = hueVars(listLook(e.categoryKey, e.look).hue), photo = hasPhoto(e.image);
  return (
    <div className="relative -mx-4 -mt-6 overflow-hidden rounded-b-map px-4 pb-6 pt-5 desk:mx-0 desk:mt-0 desk:rounded-map desk:px-6 desk:pt-6" style={{ background: v.tint }}>
      {photo ? <PhotoBackdrop image={e.image!} name={e.name} /> : <BigIcon image={e.image} categoryKey={e.categoryKey} look={e.look} deep={v.deep} />}
      <div className="pointer-events-none relative z-10 flex min-h-9 items-center justify-between gap-3">
        <BackButton className={`pointer-events-auto -my-1 ${photo ? "bg-card/90! backdrop-blur" : ""}`} />
        <span className={`pointer-events-auto -my-1 ml-auto ${photo ? "rounded-full bg-card/90 backdrop-blur [&>div]:m-0" : ""}`} style={{ color: v.deep }}>{menu}</span>
      </div>
      <div className={`relative flex items-center gap-4 ${photo ? "photo-head pointer-events-none" : "mt-10 desk:mt-12"}`}>
        {photo && <EntityRound categoryKey={e.categoryKey} />}
        <div className="min-w-0 flex-1">
          <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: v.deep }}><CategoryIcon name={listLook(e.categoryKey, e.look).icon} size={16} />{e.categoryName ?? category(e.categoryKey).label}</p>
          <h1 className="font-display text-[32px] font-bold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{e.name}</h1>
          {e.facts.length > 0 && <p className="mt-2 text-sm font-medium" style={{ color: v.deep }}>{e.facts.join("\u00a0· ").replaceAll("–", "\u2060–\u2060")}</p>}
          {e.closed && <p className="mt-2 inline-block rounded-full bg-card/80 px-2.5 py-1 text-sm font-medium text-mut">{e.closed}</p>}
        </div>
      </div>
      {e.summary && <p className="relative mt-2 text-sm text-mut">{e.summary.charAt(0).toUpperCase() + e.summary.slice(1)}</p>}
      <div className="relative mt-5 flex flex-wrap items-center gap-2">
        {children}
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
  const wish = e.logs.find((l) => l.status === "wishlisted");

  return (
    <article>
      <Head e={e} menu={<ThingMenu entityId={e.id} name={e.name} signedIn={e.signedIn} mine={e.mine} />}>
          <Suspense>
            <LogButton entityId={e.id} name={e.name} logged={logged} wished={!!wish} hidden={wish?.private ?? false}
              through={e.through} doneLabel={e.statusLabels.logged ?? "Done"} wishLabel={e.statusLabels.wishlisted ?? "For later"} signedIn={e.signedIn} />
          </Suspense>
          {e.way && <WayButton key={e.way.key} entityId={e.id} name={e.name} way={e.way.key} on={e.way.on} />}
      </Head>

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

      <AboutThing rows={e.about} />

      <ThingFriends friends={e.friends} label={e.statusLabels.logged} />

      {e.spot && e.map && (
        <section className="mt-6" aria-label="On the map">
          <PlaceMap at={e.spot} name={e.name} done={e.logs.some((l) => l.status === "logged")}><StillMap map={e.map} label={e.name} /></PlaceMap>
        </section>
      )}
    </article>
  );
}
