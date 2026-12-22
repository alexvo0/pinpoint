import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getEntity } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { category, hueVars } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { Count, Ring } from "@/components/progress";
import { LogButton } from "@/components/log-button";
import { AddToList } from "@/components/add-to-list";
import { AddYear } from "@/components/add-year";
import { EntityRound, PhotoBackdrop } from "@/components/entity-round";
import { hasPhoto } from "@/lib/images";
import { EntityThroughLine } from "@/components/through";
import { ThingMenu } from "@/components/thing-menu";
import { OwnPhotos } from "@/components/own-photos";

export async function generateMetadata({ params }: PageProps<"/e/[id]/[[...slug]]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return { title: "Not found" };
  const supabase = await createClient();
  const { data } = await supabase.from("entities").select("canonical_name").eq("id", id).maybeSingle();
  return { title: (data?.canonical_name as string | undefined) ?? "Not found" };
}

export default function EntityPage({ params }: PageProps<"/e/[id]/[[...slug]]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <EntityContent params={params} />
      </Suspense>
    </main>
  );
}

const YEAR = (d: string | null) => (d ? d.slice(0, 4) : null);

async function EntityContent({ params }: { params: PageProps<"/e/[id]/[[...slug]]">["params"] }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const e = await getEntity(id);
  if (!e) notFound();
  const v = hueVars(category(e.categoryKey).hue);
  const logged = e.logs.some((l) => l.status === "logged");
  const photo = hasPhoto(e.image);

  return (
    <article>
      <div className="relative -mx-4 -mt-6 overflow-hidden rounded-b-map px-4 pb-6 pt-5 desk:mx-0 desk:mt-0 desk:rounded-map desk:px-6 desk:pt-6" style={{ background: v.tint }}>
        {photo && <PhotoBackdrop image={e.image!} name={e.name} />}
        <div className="pointer-events-none relative z-10 flex min-h-9 items-center justify-between gap-3">
          <span className={`text-sm font-medium ${photo ? "rounded-full bg-card/80 px-3 py-1 backdrop-blur" : ""}`} style={{ color: v.deep }}>{e.categoryName ?? category(e.categoryKey).label}</span>
          <span className={`pointer-events-auto -my-1 ml-auto ${photo ? "rounded-full bg-card/80 backdrop-blur [&>div]:m-0" : ""}`} style={{ color: v.deep }}><ThingMenu entityId={e.id} name={e.name} signedIn={e.signedIn} mine={e.mine} /></span>
        </div>
        <div className={`relative flex items-center gap-4 ${photo ? "photo-head pointer-events-none" : "mt-4"}`}>
          <EntityRound image={e.image} categoryKey={e.categoryKey} name={e.name} deep={v.deep} />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">{e.name}</h1>
            {e.facts.length > 0 && <p className="mt-2 text-sm font-medium" style={{ color: v.deep }}>{e.facts.join(" · ")}</p>}
          </div>
        </div>
        {e.summary && <p className="relative mt-2 text-sm text-mut">{e.summary.charAt(0).toUpperCase() + e.summary.slice(1)}</p>}
        <div className="relative mt-5 flex flex-wrap items-center gap-2.5">
          <Suspense>
            <LogButton entityId={e.id} name={e.name} fields={e.fields} statusLabels={e.statusLabels}
              venues={e.venues} generations={e.generations} logged={logged} signedIn={e.signedIn}
              repeatable={e.repeatable} logs={e.logs} />
          </Suspense>
          <AddToList entityId={e.id} signedIn={e.signedIn} />
        </div>
      </div>

      {e.logs.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-medium text-mut">Your logs</h2>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {e.logs.map((l) => (
              <li key={l.id} className="flex min-h-14 items-center gap-2 border-b border-line pr-4 text-base last:border-b-0">
                {/* Tapping a log opens exactly that log, to change or remove it. */}
                <Link href={`?log=${l.id}`} scroll={false} replace className="flex min-h-14 flex-1 items-center justify-between gap-2 pl-4">
                  <span>{l.status === "wishlisted" ? (e.statusLabels.wishlisted ?? "Saved") : (e.statusLabels.logged ?? "Logged")}</span>
                  <span className="flex items-center gap-2 text-sm text-mut">
                    {l.rating ? <span>{l.rating / 2} stars</span> : null}
                    {YEAR(l.occurred_on)}
                  </span>
                </Link>
                {!l.occurred_on && l.status === "logged" && <AddYear logId={l.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {e.signedIn && (logged || e.photos.length > 0) && (
        <OwnPhotos photos={e.photos} name={e.name}
          logId={e.logs.find((l) => l.status === "logged")?.id ?? null} />
      )}

      <EntityThroughLine key={e.id} entityId={e.id} name={e.name} via={e.via} show={!!e.via} />

      {e.lists.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-medium text-mut">Counts for</h2>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {e.lists.map((l) => (
              <li key={l.id} className="border-b border-line last:border-b-0">
                <Link href={`/l/${l.slug}`} className="flex min-h-[62px] items-center gap-3.5 px-4">
                  <CategoryTile categoryKey={l.categoryKey} look={l.look} />
                  <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                  <Count done={l.done} total={l.total} />
                  <Ring done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} size={32} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
