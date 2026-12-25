import { Suspense } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr";
import { Peek } from "@/components/peek";
import { getExplore, getList, getQuickLists, getUser, listOpts, search, type ExploreList, type ExploreTab, type PartRow, type SearchList } from "@/lib/data";
import { FriendsNews } from "@/components/friends-news";
import { getFriendsNews } from "@/lib/profile";
import { onPhone } from "@/lib/phone";
import { asCategory, category, headingOf, plural } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { listHref, partKey, partQuery } from "@/lib/list-parts";
import { FollowRow } from "@/components/follow-plus";
import { LocateButton, LocateQuietly } from "@/components/locate-button";
import { ListView } from "@/components/list-view";
import { ExploreShell } from "@/components/explore/shell";
import { MapFirst, type MapRow } from "@/components/explore/map-first";
import { SearchResults } from "@/components/explore/search-results";
import { MAP_COOKIE, countText, inPlace } from "@/lib/explore";

export const metadata = { title: "Explore" };

const TABS: { key: ExploreTab; label: string }[] = [
  { key: "nearby", label: "Nearby" }, { key: "popular", label: "Popular" }, { key: "friends", label: "Friends" },
];

const CARD = "overflow-hidden rounded-card border border-cl bg-card";
/** How many rows of each the overview shows. A phone shows the first three. */
const FEW = 4;
/** So many cards on the map are still easy to swipe through. */
const MAP_ROWS = 14;
const H2 = "mt-5 px-1 text-sm font-medium text-mut";
type SP = Record<string, string | string[] | undefined>;

const chip = (on: boolean) => `tap-tall inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-4 text-[15px] font-medium ${on ? "bg-ink text-bg" : "bg-card border border-cl text-ink"}`;

export default function Explore({ searchParams }: PageProps<"/explore">) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
      <Suspense fallback={(
        <>
          <h1 className="flex min-h-11 items-center font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Explore</h1>
          <div className="mt-4 h-12 rounded-tabs border border-cl bg-card desk:max-w-[560px]" />
          <div className="mt-5 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />
        </>
      )}>
        <Shell searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function href(theme: string | null, tab: ExploreTab | null, l?: string) {
  const p = new URLSearchParams();
  if (theme) p.set("theme", theme);
  if (tab) p.set("tab", tab);
  if (l) p.set("l", l);
  const q = p.toString();
  return q ? `/explore?${q}` : "/explore";
}

async function Shell({ searchParams }: { searchParams: PageProps<"/explore">["searchParams"] }) {
  const [sp, quick, jar] = await Promise.all([searchParams, getQuickLists(), cookies()]);
  const q = typeof sp.find === "string" ? sp.find.slice(0, 80) : null, cat = typeof sp.c === "string" && q !== null ? sp.c : null;
  const map = jar.get(MAP_COOKIE)?.value === "1" && sp.flat !== "1";
  const theme = typeof sp.theme === "string" ? sp.theme : null, tab = TABS.find((t) => t.key === sp.tab)?.key ?? null;
  return (
    <ExploreShell q={q} category={cat ? { key: cat, label: headingOf(cat) } : null} base={href(theme, tab)} {...quick} map={map} now={`${theme}-${tab}`}>
      <Suspense key={q === null ? `${theme}-${tab}-${map}` : "search"} fallback={<div className="mt-5 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        {q !== null && (q.trim().length >= 2 || cat) ? <Found q={q} cat={cat} sp={sp} map={map} /> : q === null ? <ExploreContent sp={sp} map={map} /> : null}
      </Suspense>
    </ExploreShell>
  );
}

async function Found({ q, cat, sp, map }: { q: string; cat: string | null; sp: SP; map: boolean }) {
  const [found, phone] = await Promise.all([search(q, cat, map), onPhone()]);
  const to = (more: Record<string, string | null>) => `/explore?${new URLSearchParams(Object.entries({ find: q, c: cat, ...more }).filter((x): x is [string, string] => !!x[1]))}`;
  if (map) {
    const hits = [...(found.best ? [found.best] : []), ...found.things], placed = hits.filter((h) => found.at.has(h.id));
    const things: MapRow[] = placed.length ? [{
      key: "things", listId: "", part: null, name: found.best?.name ?? `${placed.length} ${plural(cat, placed.length)}`,
      sub: found.best ? (placed.length > 1 ? `${category(found.best.type).label}, and ${placed.length - 1} more` : category(found.best.type).label) : `with \u201c${q.trim()}\u201d in the name`,
      code: null, href: found.best ? `/e/${found.best.id}/${found.best.slug}` : null, categoryKey: placed[0].type, look: null, mark: null, shapes: false, done: 0,
      given: {
        points: placed.map((h) => [...found.at.get(h.id)!, h.done ? 1 : 0, 1, h.id, null]),
        things: placed.map((h) => ({ id: h.id, name: h.name, slug: h.slug, type: h.type, year: null, place: null, done: h.done, logged: h.logged, rating: null, via: null, way: h.way })),
      },
    }] : [];
    const lists: MapRow[] = found.lists.filter((l) => !l.flat).map((l) => ({
      key: l.key, listId: l.id, part: l.part?.id ?? null, name: l.name, sub: countText(l.total, l.done, l.categoryKey, l.part?.own ? null : (l.part ?? l.scope)?.name),
      code: l.part?.code ?? null, href: l.href, categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: l.categoryKey === "country" && !l.part, done: l.done, way: l.way, given: null,
    }));
    const rows = found.best ? [...things, ...lists] : [...lists, ...things];
    // "Cars" is a list without places: then the race tracks alone would be a strange answer.
    if (rows.length && (found.best || !found.lists[0]?.flat)) return <MapFirst key={q} rows={rows} />;
  }
  // On a computer the list you pick opens beside the results, or only that part of it.
  const same = (l: SearchList) => l.slug === sp.l && (l.part ? sp[l.part.fact ? "fact" : "part"] === partKey(l.part) : !sp.part && !sp.fact);
  const open = typeof sp.l === "string" ? found.lists.find(same) ?? null : found.lists[0] ?? null;
  const chosen = typeof sp.l === "string" ? sp.l : open?.slug ?? null;
  const beside: SP = typeof sp.l === "string" || !open?.part ? sp : { ...sp, ...partQuery(partKey(open.part)), own: "1" };
  return (
    <div className="desk:mt-5 desk:grid desk:grid-cols-[minmax(320px,560px)_1fr] desk:gap-6">
      <div className="[&>:first-child]:mt-4 desk:[&>:first-child]:mt-0">
        {map && <p className="px-1 text-sm text-mut">This has no spot on the map, so you see lists.</p>}
        <SearchResults q={q} cat={cat} found={found} href={(c) => to({ c })} pick={{ chosen: open?.key ?? null, href: (l) => to({ l: l.slug, ...(l.part && { ...partQuery(partKey(l.part)), own: "1" }) }) }} />
      </div>
      <section className="hidden desk:block" aria-label="Chosen list">
        {chosen && !phone && <Suspense key={`${chosen}-${beside.part}-${beside.fact}`} fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><OpenList slug={chosen} sp={beside} /></Suspense>}
      </section>
    </div>
  );
}

async function ExploreContent({ sp, map }: { sp: SP; map: boolean }) {
  const themeKey = typeof sp.theme === "string" ? sp.theme : null;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? null;
  const [{ themes, theme, city, here, parts, popular, popularParts, chosen, friends, yours }, phone, user, news, quick] = await Promise.all([getExplore(themeKey, tab), onPhone(), getUser(),
    !map && !themeKey && (!tab || tab === "friends") ? getFriendsNews() : [], getQuickLists()]);
  const followers = new Map(popularParts.map((p) => [p.partId, p.followers]));
  const types = quick.lists.filter((l) => l.type).sort((a, b) => (followers.get(b.type!.id) ?? 0) - (followers.get(a.type!.id) ?? 0));
  const tk = theme?.key ?? null;
  const chips = themes.length > 0 && (
    <nav aria-label="Themes" className={`-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:px-0 ${map ? "" : "-mt-1 desk:flex-col"}`}>
      <Link href={href(null, null)} className={chip(!tk)} aria-current={!tk ? "page" : undefined}>All</Link>
      {themes.map((t) => (
        <Link key={t.key} href={href(t.key, null)} className={chip(tk === t.key)} aria-current={tk === t.key ? "page" : undefined}>{t.name}</Link>
      ))}
    </nav>
  );

  // The heading already names the city, so "Top museums in Amsterdam" is "Top museums" below it.
  const short = (l: ExploreList) => (city && here.includes(l) && l.name.endsWith(` in ${city.name}`) ? l.name.slice(0, -` in ${city.name}`.length) : l.name);
  const size = (l: PartRow) => countText(l.total, l.done, l.categoryKey, l.place);
  // A part that people follow by itself stands among the lists, by how many follow it. With as many, the whole list goes first.
  const ranked: (ExploreList | (PartRow & { followers: number }))[] = [...popular, ...popularParts].sort((a, b) => b.followers - a.followers || Number("partId" in a) - Number("partId" in b));
  if (map) {
    const ofList = (l: ExploreList): MapRow => ({
      key: l.id, listId: l.id, part: null, name: short(l), sub: countText(l.total, l.done, l.categoryKey), code: null, href: `/l/${l.slug}`,
      categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: l.categoryKey === "country", done: l.done, way: l.way, given: null,
    });
    const ofPart = (l: PartRow): MapRow => ({
      key: `${l.id}-${l.partId}`, listId: l.id, part: l.partId, name: l.name, sub: size(l), code: null, href: l.href,
      categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: false, done: l.done, way: l.way, given: null,
    });
    const flat = new Set(quick.lists.filter((l) => l.flat).map((l) => l.id));
    // What is near you first, then the rest of the world.
    const rows = [...here.map(ofList), ...(tab && tab !== "nearby" ? [] : parts.map(ofPart)), ...yours.filter((l) => !l.flat).map(ofList),
      ...(tab === "friends" ? friends.filter((l) => !l.flat).map(ofList) : ranked.filter((l) => !flat.has(l.id)).map((l) => ("partId" in l ? ofPart(l) : ofList(l))))].slice(0, MAP_ROWS);
    if (rows.length) return <div className="mt-2 desk:mt-4">{chips}<LocateQuietly known={city?.from === "phone"} /><MapFirst key={`${tk}-${tab}`} rows={rows} chips={!!chips} /></div>;
  }
  const pick = typeof sp.l === "string" ? sp.l : (here[0] ?? popular[0] ?? friends[0] ?? yours[0])?.slug;

  const pad = tab ? "py-3" : "py-1.5 desk:py-3", lines = tab ? "line-clamp-2" : "line-clamp-1 desk:line-clamp-2";
  // A category with one list has no heading of its own: the small line names it, unless the list or its count does already.
  const small = (l: ExploreList, alone: boolean) => {
    const about = alone && asCategory(l.under) ? headingOf(l.under!) : null, count = l.catalogue ? `${countText(l.total, 0, l.categoryKey)} to pick from` : countText(l.total, l.done, l.categoryKey);
    return `${l.mine ? "Your own list, " : ""}${about && !`${l.name} ${count}`.toLowerCase().includes(about.toLowerCase()) ? `${about}, ` : ""}${count}`;
  };
  const row = (l: ExploreList, alone = false) => (
    <FollowRow key={l.id} listId={l.id} name={l.name} long={l.total > 4000}>
      <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
      <Peek listId={l.id} slug={l.slug} name={l.name} categoryKey={l.categoryKey} look={l.look} signedIn={!!user}
        sub={countText(l.total, l.done, l.categoryKey)}
        tile={<CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} size={44} />}
        className={`min-w-0 flex-1 ${pad} desk:hidden`}>
        <span className={`${lines} text-base font-medium leading-snug`}>{short(l)}</span>
        <span className="text-sm text-mut">{small(l, alone)}</span>
      </Peek>
      <Link href={href(tk, tab, l.slug)} scroll={false} className={`hidden min-w-0 flex-1 py-3 desk:block ${pick === l.slug ? "text-acc" : ""}`}>
        <span className={`${lines} text-base font-medium leading-snug`}>{short(l)}</span>
        <span className="text-sm text-mut">{small(l, alone)}</span>
      </Link>
    </FollowRow>
  );
  // A part of a big list: what it has near you, or "Ferrari cars". `below`: it stands under its list in a theme.
  const part = (l: PartRow, below = false) => {
    const link = (pads: string) => (
      <Link href={l.href} className={`flex min-w-0 flex-1 items-center gap-3.5 ${pads}`}>
        <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={below ? null : l.mark} size={below ? 32 : undefined} />
        <span className="min-w-0 flex-1">
          <span className={`${lines} text-base font-medium leading-snug`}>{l.name}</span>
          <span className="text-sm text-mut">{size(l)}</span>
        </span>
        {!l.open && <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />}
      </Link>
    );
    const key = `${l.id}-${l.partId}`, left = below ? "pl-9" : "";
    return l.open
      ? <FollowRow key={key} listId={l.id} part={l.partId} name={l.place ? `${l.name} in ${inPlace(l.place)}` : l.name} className={left}>{link(pad)}</FollowRow>
      : <li key={key} className="border-b border-line last:border-b-0">{link(`${tab ? "min-h-[62px]" : "min-h-14 desk:min-h-[62px]"} px-4 ${pad} ${left} hover:bg-bg`)}</li>;
  };
  // Up to three of its parts by type stand below a list in its theme ("Ferrari cars" below Cars): what most people follow, then the largest. The page of the list has them all.
  const typesOf = (id: string) => types.filter((t) => t.type!.listId === id && !chosen.has(`${id}-${t.type!.id}`)).slice(0, 3).map((t) => part({
    id, partId: t.type!.id, slug: t.slug, name: t.name, place: null, open: true, href: listHref(t.slug, t.type), categoryKey: t.categoryKey, look: t.look, mark: t.mark, way: null, done: 0, total: t.total }, true));
  // The overview shows a list once: near you first, then popular, then among friends.
  const either = (l: (typeof ranked)[number]) => ("partId" in l ? part(l) : row(l));
  const popularNow = ranked.slice(0, FEW);
  const amongFriends = friends.filter((l) => !here.includes(l) && !popularNow.includes(l)).slice(0, FEW);
  const whole = tab === "friends" ? friends : ranked;
  // A theme shows all its lists by category, what is near you first in each.
  const groups = new Map<string, ExploreList[]>();
  if (theme && !tab) for (const l of [...here, ...popular]) { const k = asCategory(l.under) ?? ""; groups.set(k, [...(groups.get(k) ?? []), l]); }
  const all = [...groups], apart = all.filter(([k, lists]) => k && (lists.length > 1 || groups.size === 1)), rest = all.filter((g) => !apart.includes(g)).flatMap((g) => g[1]);
  const nothing = <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>Nothing new to follow here.</p>;

  return (
    <div className="mt-3 desk:mt-5 desk:grid desk:grid-cols-[150px_minmax(320px,440px)_1fr] desk:gap-6">
      {chips}
      <section className="desk:[&>:first-child]:mt-0">
        {map && <p className="mt-3 px-1 text-sm text-mut">This has no spot on the map, so you see lists.</p>}
        {!tab && !theme && (
          <>
            {city && here.length + parts.length > 0 && (
              <Few title={`Nearby in ${city.name}`} all={href(null, "nearby")}>
                {here.slice(0, FEW).map((l) => row(l))}
                {parts.slice(0, Math.max(0, FEW - here.length)).map((l) => part(l))}
              </Few>
            )}
            {!city && <p className="mt-3 px-1"><LocateButton known={false}>See what&rsquo;s near you</LocateButton></p>}
            {popularNow.length > 0 && <Few title="Popular" all={href(null, "popular")}>{popularNow.map(either)}</Few>}
            {amongFriends.length > 0 && <Few title="Friends" all={href(null, "friends")}>{amongFriends.map((l) => row(l))}</Few>}
            <FriendsNews news={news} big />
            <LocateQuietly known={city?.from === "phone"} />
            {here.length + parts.length + popular.length + friends.length === 0 && nothing}
          </>
        )}
        {theme && !tab && (
          <>
            {/* A heading for a category with several lists; those with one stand together. With one category the theme says it already: "Films" under Films. */}
            {apart.map(([k, lists]) => (
              <section key={k} aria-label={headingOf(k)} className={groups.size > 1 ? "" : "mt-4"}>
                {groups.size > 1 && <h2 className="mb-2 mt-4 px-1 text-sm font-medium text-mut">{headingOf(k)}</h2>}
                <ul className={CARD}>{lists.flatMap((l) => [row(l), ...typesOf(l.id)])}</ul>
              </section>
            ))}
            {rest.length > 0 && (
              <section aria-label="More lists" className={apart.length ? "" : "mt-4"}>
                {apart.length > 0 && <h2 className="mb-2 mt-4 px-1 text-sm font-medium text-mut">More in {theme.name}</h2>}
                <ul className={CARD}>{rest.flatMap((l) => [row(l, true), ...typesOf(l.id)])}</ul>
              </section>
            )}
            {!groups.size && nothing}
            {yours.length > 0 && (
              <details className={`${CARD} group mt-4`} open={!groups.size}>
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 font-medium [&::-webkit-details-marker]:hidden">
                  You follow {yours.length} {yours.length === 1 ? "list" : "lists"} here<CaretDown size={16} className="text-mut transition-transform group-open:rotate-180" aria-hidden /></summary>
                <ul className="border-t border-line">
                  {yours.map((l) => (
                    <li key={l.id} className="border-b border-line last:border-b-0">
                      <Link href={`/l/${l.slug}`} className="flex min-h-[62px] items-center gap-3.5 px-4 hover:bg-bg">
                        <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
                        <span className="min-w-0 flex-1 py-2"><span className="block truncate text-base font-medium">{l.name}</span>
                          <OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} word={l.word} /></span>
                        <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />
                      </Link>
                    </li>
                  )).flatMap((x, i) => [x, ...typesOf(yours[i].id)])}
                </ul>
              </details>
            )}
          </>
        )}
        {tab && (
          <div className="mt-2 flex min-h-11 items-center gap-1">
            <Link href={href(tk, null)} aria-label="Back to Explore" className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full"><CaretLeft size={20} aria-hidden /></Link>
            <h2 className="min-w-0 flex-1 truncate font-display text-[22px] font-semibold tracking-[-0.03em]">{tab === "nearby" && city ? `Nearby in ${city.name}` : TABS.find((t) => t.key === tab)!.label}</h2>
            {tab === "nearby" && city && <LocateButton known={city.from === "phone"}>{city.from === "phone" ? "Look again" : "Use my location"}</LocateButton>}
          </div>
        )}
        {tab === "nearby" && !city && (
          <div className="mt-1.5 rounded-card border border-cl bg-card px-4 py-4">
            <p className="font-medium">See lists for where you are</p>
            <p className="mt-1 text-sm text-mut">Your location is only used to find the city. It isn&rsquo;t kept.</p>
            <div className="mt-3"><LocateButton known={false} className="btn inline-flex items-center gap-2 px-5 disabled:opacity-60">Use my location</LocateButton></div>
          </div>
        )}
        {tab === "nearby" && city && (
          <>
            {here.length > 0 && <ul className={`${CARD} mt-1.5`}>{here.map((l) => row(l))}</ul>}
            {here.length > 0 && parts.length > 0 && <h2 className={H2}>From bigger lists</h2>}
            {parts.length > 0 && <ul className={`${CARD} ${here.length ? "mt-2" : "mt-1.5"}`}>{parts.map((l) => part(l))}</ul>}
            {!here.length && !parts.length && <p className={`${CARD} mt-1.5 px-4 py-4 text-sm text-mut`}>{theme ? `Nothing in ${theme.name} here yet.` : "No lists here yet."}</p>}
          </>
        )}
        {tab === "friends" && <FriendsNews news={news} />}
        {(tab === "popular" || tab === "friends") && (whole.length > 0 ? <ul className={`${CARD} mt-1.5`}>{whole.map(either)}</ul> : (
          <p className={`${CARD} mt-1.5 px-4 py-4 text-sm text-mut`}>
            {tab === "friends" ? "Lists that friends follow and you don't will stand here." : "Nothing new to follow here."}
          </p>
        ))}
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone && <Suspense key={pick} fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><OpenList slug={pick} sp={sp} /></Suspense>}
      </section>
    </div>
  );
}

/** One part of the overview: its first rows, and a heading that opens it whole. */
function Few({ title, all, children }: { title: string; all: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mt-1.5 desk:mt-4">
      <Link href={all} aria-label={`${title}, see all`} className="flex min-h-11 items-center justify-between gap-3 px-1">
        <h2 className="min-w-0 truncate font-display text-xl font-semibold tracking-[-0.03em] desk:text-[22px]">{title}</h2>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-acc">See all<CaretRight size={14} weight="bold" aria-hidden /></span>
      </Link>
      <ul className={`${CARD} desk:mt-1.5 max-desk:[&>li]:min-h-14 max-desk:[&>li:nth-child(3)]:border-b-0 max-desk:[&>li:nth-child(n+4)]:hidden`}>{children}</ul>
    </section>
  );
}

/** The list looked inside on a computer. Streams on its own so the lists show at once. */
async function OpenList({ slug, sp }: { slug: string; sp: SP }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
