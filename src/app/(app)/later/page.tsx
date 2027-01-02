import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Flag } from "@/components/flag";
import { KeptPage, LastPage } from "@/components/last-page";
import { LaterList } from "@/components/later-list";
import { Menu } from "@/components/list-controls";
import { StillMap } from "@/components/list-map";
import { LoadingRows } from "@/components/loading";
import { MapExplorer } from "@/components/map/map-explorer";
import { PageTop } from "@/components/page-top";
import { headingOf } from "@/lib/categories";
import { getUser } from "@/lib/data";
import { pointsMap, project } from "@/lib/geo";
import { getLater, type Later, type Place } from "@/lib/later";
import { getNearCity, spotOf } from "@/lib/nearby";
import { kmBetween, type Spot } from "@/lib/spot";

export const metadata: Metadata = { title: "For later" };

/** Under a heading per category stand the nearest few. */
const FEW = 3;
/** What counts as around you, for where the map opens. */
const AROUND_KM = 40;

export default function LaterPage({ searchParams }: PageProps<"/later">) {
  return (
    <main className="on-sheet on-sheet-wide mx-auto max-w-[1180px] px-4 pt-5 desk:px-6">
      <PageTop inMenu title="For later" back="/me" label="Back to your profile" />
      <Suspense fallback={<LastPage><LoadingRows rows={4} className="mt-4" /></LastPage>}>
        <KeptPage><LaterContent searchParams={searchParams} /></KeptPage>
      </Suspense>
    </main>
  );
}

/** How many there are per key, the most first. */
function countBy<T>(of: T[], key: (x: T) => string): [string, T[]][] {
  const by = new Map<string, T[]>();
  for (const x of of) by.set(key(x), [...(by.get(key(x)) ?? []), x]);
  return [...by].sort((a, b) => b[1].length - a[1].length);
}

/** Everything you saved, by category and then by place (Alex, 29 Dec 2026). Nothing chosen: a heading per category. The map is only there for things with a place. */
async function LaterContent({ searchParams }: { searchParams: PageProps<"/later">["searchParams"] }) {
  const [user, sp] = await Promise.all([getUser(), searchParams]);
  if (!user) redirect("/login?next=/later");
  const [all, city] = await Promise.all([getLater(), getNearCity().catch(() => null)]);
  if (!all?.length) {
    return (
      <p className="px-8 py-8 text-center text-sm leading-relaxed text-mut">
        {!all ? "This didn't load. Reload to try again." : <>
          <span className="pointer-coarse:hidden">Point at anything on a list and tap the heart, and it waits here.</span>
          <span className="hidden pointer-coarse:inline">Pull anything on a list to the right, and it waits here.</span>
        </>}
      </p>
    );
  }
  const spot = city && await spotOf(city.id).catch(() => null);
  const categories = countBy(all, (r) => r.category), open = categories.find(([key]) => key === sp.c)?.[0] ?? (categories.length === 1 ? categories[0][0] : null);
  const inIt = open ? all.filter((r) => r.category === open) : all;

  // The place starts where you are, when you saved something there.
  const places = open ? countBy(inIt.filter((r) => r.place), (r) => r.place!.id).map(([id, rows]) => ({ ...(rows[0].place as Place), id, n: rows.length })) : [];
  const usual = places.find((p) => p.id === city?.id)?.id ?? "all";
  const place = places.find((p) => p.id === (typeof sp.place === "string" ? sp.place : usual)) ?? null;
  const rows = place ? inIt.filter((r) => r.place?.id === place.id) : inIt;

  const pills = categories.length > 1 && (
    <nav aria-label="Category" data-pills className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
      {[null, ...categories].map((c) => {
        const key = c?.[0] ?? null, on = key === open;
        return (
          <Link key={key ?? "all"} href={key ? `/later?c=${encodeURIComponent(key)}` : "/later"} replace scroll={false} aria-current={on ? "true" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium ${on ? "border-ink bg-ink text-bg" : "border-edge bg-pill hover:bg-segb"}`}>
            {key ? headingOf(key) : "All"}<span className="tabular-nums opacity-70">{(c?.[1].length ?? all.length).toLocaleString("en")}</span>
          </Link>
        );
      })}
    </nav>
  );
  const map = mapOf(rows, place ? null : spot);
  const list = open
    ? <LaterList key={`${open} ${place?.id}`} groups={[{ key: open, title: null, href: null, rows }]} from={spot} few={null} alike={!!place || (places.length === 1 && places[0].n === rows.length)} />
    : <LaterList key="all" groups={categories.map(([key, of]) => ({ key, title: headingOf(key), href: `/later?c=${encodeURIComponent(key)}`, rows: of }))} from={spot} few={FEW} />;
  return (
    <>
      {pills}
      <div className={map ? "desk:mt-3 desk:grid desk:grid-cols-[minmax(320px,400px)_1fr] desk:grid-rows-[auto_1fr] desk:gap-x-6" : "max-w-2xl"}>
        {open && (
          <div className="mt-3 flex min-h-11 items-center justify-between gap-3 px-1 desk:col-start-1 desk:row-start-1">
            <h2 className="heading">{rows.length.toLocaleString("en")} saved</h2>
            {places.length > 1 && (
              <Menu pill param="place" usual={usual} current={place?.id ?? "all"} label={place?.name ?? "Everywhere"} icon={place?.code && <Flag code={place.code} size={18} />}
                items={[{ key: "all", label: "Everywhere", n: inIt.length }, ...places.map((p) => ({ key: p.id, label: p.name, n: p.n, icon: p.code && <Flag code={p.code} size={18} /> }))]} />
            )}
          </div>
        )}
        {map && (
          <div className="mt-3 desk:col-start-2 desk:row-span-2 desk:row-start-1">
            <MapExplorer listId="" part={null} fact={null} rev={rows.length} shapes={false} bounds={map.bounds} all={map.all} label="what you saved for later" given={map.given} hearts={map.ids}
              className="aspect-[5/3] desk:sticky desk:top-6 desk:aspect-auto desk:h-[calc(100dvh-240px)] desk:min-h-[380px]">
              {map.still && <StillMap map={map.still} label="what you saved for later" />}
            </MapExplorer>
          </div>
        )}
        <div className={open ? "mt-3 desk:col-start-1 desk:row-start-2 desk:mt-2" : "desk:col-start-1 desk:row-start-1"}>{list}</div>
      </div>
    </>
  );
}

type Box = [number, number, number, number];
/** The things with a spot on a map, opened on those around you when there are any. */
function mapOf(rows: Later[], here: Spot | null) {
  const on = rows.flatMap((r) => (r.lat !== null && r.lng !== null ? [{ r, lat: r.lat, lng: r.lng }] : []));
  if (!on.length) return null;
  const near = here ? on.filter((x) => kmBetween(here, x) <= AROUND_KM) : [];
  const boxOf = (of: typeof on): Box => {
    const xs = of.map((x) => x.lng), ys = of.map((x) => x.lat), w = Math.min(...xs), e = Math.max(...xs), s = Math.min(...ys), n = Math.max(...ys);
    const dx = Math.max((e - w) * 0.15, 0.02), dy = Math.max((n - s) * 0.2, 0.012);
    return [Math.max(-180, w - dx), Math.max(-80, s - dy), Math.min(180, e + dx), Math.min(82, n + dy)];
  };
  const whole = boxOf(on), some = near.length > 0 && near.length < on.length;
  const still = pointsMap(on.map(({ lat, lng }) => [...project(lng, lat), 1, 1]), 5 / 3);
  return {
    bounds: some ? boxOf(near) : whole, ...(some && { all: whole }), still, ids: on.map((x) => x.r.id),
    given: {
      points: on.map(({ r, lat, lng }): [number, number, number, number, string, null] => [lng, lat, 0, 1, r.id, null]),
      things: on.map(({ r }) => ({ id: r.id, name: r.name, slug: r.slug, type: r.type, year: null, place: r.place?.name ?? null, done: false, logged: false, rating: null, via: null })),
    },
  };
}
