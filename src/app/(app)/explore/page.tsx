import { Suspense } from "react";
import Link from "next/link";
import { CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr";
import { LoadingList, LoadingRows } from "@/components/loading";
import { Peek } from "@/components/peek";
import { fitName } from "@/lib/name-width";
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
import { oursInfo } from "@/components/open/ours";
import { ExploreShell } from "@/components/explore/shell";
import { MapFirst, type MapRow } from "@/components/explore/map-first";
import { SearchResults } from "@/components/explore/search-results";
import { FitName } from "@/components/fit-name";
import { REAL_FOLLOWERS } from "@/lib/popular";
import { countText, sizeText, inPlace } from "@/lib/explore";
import { partNames } from "@/lib/names-line";
import { KeptPage, LastPage, Piece } from "@/components/last-page";

export const metadata = { title: "Explore" };

const TABS: { key: ExploreTab; label: string }[] = [
  { key: "nearby", label: "Nearby" }, { key: "popular", label: "Popular" }, { key: "friends", label: "Friends" },
];

const CARD = "card";
/** How many rows of each the overview shows on a computer. A phone has them three to a card, in cards to swipe through. */
const FEW = 4, SWIPE = 9;
/** So many cards on the map are still easy to swipe through. */
const MAP_ROWS = 14;
const H2 = "mt-5 heading";
type SP = Record<string, string | string[] | undefined>;

const chip = (on: boolean) => `tap-tall inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-3.5 text-[15px] ${on ? "bg-ink/9 font-semibold text-ink" : "font-medium text-mut hover:text-ink"}`;

export default function Explore({ searchParams }: PageProps<"/explore">) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
      <Suspense fallback={(
        <LastPage>
          <h1 className="page-title flex min-h-11 items-center">Explore</h1>
          <div className="mt-4 h-12 rounded-full bg-pill desk:max-w-[560px]" />
          <LoadingRows className="mt-5" />
        </LastPage>
      )}>
        <KeptPage><Shell searchParams={searchParams} /></KeptPage>
      </Suspense>
    </main>
  );
}

function href(theme: string | null, tab: ExploreTab | null, l?: string, map = false) {
  const p = new URLSearchParams();
  if (theme) p.set("theme", theme);
  if (tab) p.set("tab", tab);
  if (l) p.set("l", l);
  if (map) p.set("map", "1");
  const q = p.toString();
  return q ? `/explore?${q}` : "/explore";
}

async function Shell({ searchParams }: { searchParams: PageProps<"/explore">["searchParams"] }) {
  const [sp, quick] = await Promise.all([searchParams, getQuickLists()]);
  const q = typeof sp.find === "string" ? sp.find.slice(0, 80) : null, cat = typeof sp.c === "string" && q !== null ? sp.c : null;
  const theme = typeof sp.theme === "string" ? sp.theme : null, themeName = quick.themes.find((t) => t.key === theme)?.name;
  // The map is only on when the address says so, so Explore always opens on lists. A theme without places (films, books) has
  // none, but the way to the next theme remembers that it was on.
  const asked = sp.map === "1", placed = q !== null || !theme || quick.lists.some((l) => !l.flat && !l.type && l.themes.includes(themeName ?? ""));
  const map = asked && placed;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? null;
  return (
    <ExploreShell q={q} category={cat ? { key: cat, label: headingOf(cat) } : null} base={href(theme, tab, undefined, asked)} {...quick} map={map} placed={placed} now={`${theme}-${tab}-${map}`}>
      <Suspense key={q === null ? `${theme}-${tab}-${map}` : "search"} fallback={<LastPage piece="rows"><LoadingRows className="mt-5" /></LastPage>}><Piece name="rows">
        {q !== null && (q.trim().length >= 2 || cat) ? <Found q={q} cat={cat} sp={sp} map={map} /> : q === null ? <ExploreContent sp={sp} map={map} asked={asked} /> : null}
      </Piece></Suspense>
    </ExploreShell>
  );
}

async function Found({ q, cat, sp, map }: { q: string; cat: string | null; sp: SP; map: boolean }) {
  const [found, phone] = await Promise.all([search(q, cat, map), onPhone()]);
  const to = (more: Record<string, string | null>) => `/explore?${new URLSearchParams(Object.entries({ find: q, c: cat, map: map ? "1" : null, ...more }).filter((x): x is [string, string] => !!x[1]))}`;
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
      key: l.key, listId: l.id, part: l.part?.id ?? null, name: l.name, sub: sizeText(l, l.part?.own ? null : (l.part ?? l.scope)?.name),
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
        {map && <p className="text-sm text-mut">This has no spot on the map, so you see lists.</p>}
        <SearchResults q={q} cat={cat} found={found} href={(c) => to({ c })} pick={{ chosen: open?.key ?? null, href: (l) => to({ l: l.slug, ...(l.part && { ...partQuery(partKey(l.part)), own: "1" }) }) }} />
      </div>
      <section className="hidden desk:block" aria-label="Chosen list">
        {chosen && !phone && <Suspense key={`${chosen}-${beside.part}-${beside.fact}`} fallback={<LoadingList />}><OpenList slug={chosen} sp={beside} /></Suspense>}
      </section>
    </div>
  );
}

async function ExploreContent({ sp, map, asked }: { sp: SP; map: boolean; asked: boolean }) {
  const themeKey = typeof sp.theme === "string" ? sp.theme : null;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? null;
  const [{ themes, theme, city, here, parts, popular, chosen, friends, yours }, phone, user, news, quick] = await Promise.all([getExplore(themeKey, tab, map), onPhone(), getUser(),
    !map && !themeKey && (!tab || tab === "friends") ? getFriendsNews() : [], getQuickLists()]);
  const followers = new Map(popular.flatMap((p) => ("partId" in p ? [[p.partId, p.followers]] : [])));
  const isList = (l: (typeof popular)[number]): l is ExploreList => !("partId" in l);
  const types = quick.lists.filter((l) => l.type).sort((a, b) => (followers.get(b.type!.id) ?? 0) - (followers.get(a.type!.id) ?? 0));
  const tk = theme?.key ?? null;
  const chips = themes.length > 0 && (
    <nav aria-label="Themes" className={`-mx-4 flex gap-0.5 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:px-0 ${map ? "" : "-mt-1 desk:flex-col"}`}>
      <Link href={href(null, null, undefined, asked)} className={chip(!tk)} aria-current={!tk ? "page" : undefined}>All</Link>
      {themes.map((t) => (
        <Link key={t.key} href={href(t.key, null, undefined, asked)} className={chip(tk === t.key)} aria-current={tk === t.key ? "page" : undefined}>{t.name}</Link>
      ))}
    </nav>
  );

  // The heading already names the city, so "Top museums in Amsterdam" is "Top museums" below it.
  const short = (l: ExploreList) => (city && here.includes(l) && l.name.endsWith(` in ${city.name}`) ? l.name.slice(0, -` in ${city.name}`.length) : l.name);
  const size = (l: PartRow) => l.under ? sizeText({ ...l, catalogue: false }) : countText(l.total, l.categoryKey, l.place);
  if (map) {
    const ofList = (l: ExploreList): MapRow => ({
      key: l.id, listId: l.id, part: null, name: short(l), sub: sizeText(l), code: null, href: `/l/${l.slug}`,
      categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: l.categoryKey === "country", done: l.done, way: l.way, given: null,
    });
    const ofPart = (l: PartRow): MapRow => ({
      key: `${l.id}-${l.partId}`, listId: l.id, part: l.partId, name: l.name, sub: size(l), code: null, href: l.href,
      categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: false, done: l.done, way: l.way, given: null,
    });
    const flat = new Set(quick.lists.filter((l) => l.flat).map((l) => l.id));
    const known = popular.filter((l) => !flat.has(l.id)).map((l) => (isList(l) ? ofList(l) : ofPart(l)));
    // The overview keeps its headings: near you, then what is popular.
    const close = [...here.map(ofList), ...parts.filter((l) => l.open).map(ofPart)].slice(0, 3);
    const rows: MapRow[] = !tab && !theme
      ? [...close.map((x) => ({ ...x, group: `Nearby in ${city?.name}` })), ...known.filter((x) => !close.some((c) => c.listId === x.listId)).slice(0, 6).map((x) => ({ ...x, group: "Popular" }))]
      : [...here.map(ofList), ...(tab && tab !== "nearby" ? [] : parts.map(ofPart)), ...yours.filter((l) => !l.flat).map(ofList),
        ...(tab === "friends" ? friends.filter((l) => !l.flat).map(ofList) : known)].slice(0, MAP_ROWS);
    if (rows.length) return <div className="mt-2 desk:mt-4">{chips}<LocateQuietly known={city?.from === "phone"} /><MapFirst key={`${tk}-${tab}`} rows={rows} chips={!!chips} /></div>;
  }
  const pick = typeof sp.l === "string" ? sp.l : (here[0] ?? popular[0] ?? friends[0] ?? yours[0])?.slug;

  // The overview on a phone: names on one line, so every card is as high.
  const over = !tab && !theme;
  const pad = tab ? "py-3" : "py-1.5 desk:py-3";
  // A category with one list has no heading of its own: the small line names it, unless the list or its count does already.
  const small = (l: ExploreList, alone: boolean) => {
    const about = alone && asCategory(l.under) ? headingOf(l.under!) : null, count = sizeText(l);
    return `${l.mine ? "Your own list, " : ""}${about && !`${l.name} ${count}`.toLowerCase().includes(about.toLowerCase()) ? `${about}, ` : ""}${count}`;
  };
  const row = (l: ExploreList, alone = false) => (
    <FollowRow key={l.id} listId={l.id} name={l.name} long={!l.catalogue && l.total > 4000}>
      <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
      <Peek listId={l.id} slug={l.slug} name={l.name} categoryKey={l.categoryKey} look={l.look} signedIn={!!user}
        sub={sizeText(l)}
        tile={<CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} size={44} />}
        className={`min-w-0 flex-1 [container-type:inline-size] ${pad} desk:hidden`}>
        {over ? <FitName name={short(l)} /> : <span className="line-clamp-2 font-medium leading-5" style={{ fontSize: fitName(short(l)) }}>{short(l)}</span>}
        <span className={`text-sm text-mut ${over ? "block truncate" : ""}`}>{small(l, alone)}</span>
      </Peek>
      <Link href={href(tk, tab, l.slug)} scroll={false} className={`hidden min-w-0 flex-1 py-3 [container-type:inline-size] desk:block ${pick === l.slug ? "text-acc" : ""}`}>
        <span className="line-clamp-2 font-medium leading-5" style={{ fontSize: fitName(short(l)) }}>{short(l)}</span>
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
          {over ? <FitName name={l.name} /> : <span className={`${tab ? "line-clamp-2" : "line-clamp-1 desk:line-clamp-2"} text-base font-medium leading-snug`}>{l.name}</span>}
          <span className={`text-sm text-mut ${over ? "block truncate" : ""}`}>{size(l)}</span>
        </span>
        {!l.open && <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />}
      </Link>
    );
    const key = `${l.id}-${l.partId}`, left = below ? "pl-9" : "";
    return l.open
      ? <FollowRow key={key} listId={l.id} part={l.partId || undefined} name={l.place ? `${l.name} in ${inPlace(l.place)}` : l.name} className={left}>{link(pad)}</FollowRow>
      : <li key={key} className="border-b border-line last:border-b-0">{link(`${tab ? "min-h-[62px]" : "min-h-14 desk:min-h-[62px]"} px-4 ${pad} ${left} hover:bg-bg`)}</li>;
  };
  // Up to three of its parts by type stand below a list in its theme ("Ferrari cars" below Cars): what most people follow, then the largest. The page of the list has them all.
  const typesOf = (id: string) => types.filter((t) => t.type!.listId === id && !chosen.has(`${id}-${t.type!.id}`)).slice(0, 3).map((t) => part({
    id, partId: t.type!.id, slug: t.slug, name: t.name, place: null, open: true, href: listHref(t.slug, t.type), categoryKey: t.categoryKey, look: t.look, mark: t.mark, way: null, done: 0, total: t.total }, true));
  // Smaller lists stand below the one they are inside: the famous ones, with types up to three together, and the rest by name in one line (Alex, 30 Dec 2026).
  const insideOf = (l: ExploreList) => {
    const inside = nested.get(l.id) ?? [], shown = inside.filter((x) => x.famous || x.followers >= REAL_FOLLOWERS).slice(0, 3), more = inside.length - shown.length;
    return [
      ...shown.map((x) => part({ id: x.id, partId: "", slug: x.slug, name: x.name, place: null, open: true, href: `/l/${x.slug}`, categoryKey: x.categoryKey, under: x.under, look: x.look, mark: null, way: null, done: 0, total: x.total }, true)),
      ...typesOf(l.id).slice(0, 3 - shown.length),
      ...(more ? [<li key={`${l.id}-more`} className="border-b border-line last:border-b-0"><Link href={`/l/${l.slug}`} className="flex min-h-11 items-center gap-1 pl-[82px] pr-4 text-sm font-medium text-acc hover:bg-bg">{partNames(inside.filter((x) => !shown.includes(x)).sort((a, b) => b.followers - a.followers || b.total - a.total).map((x) => x.name))}<CaretRight size={13} weight="bold" aria-hidden /></Link></li>] : []),
    ];
  };
  // The overview shows a list once: near you first, then popular, then among friends.
  const either = (l: ExploreList | PartRow) => ("partId" in l ? part(l) : row(l));
  const popularNow = popular.slice(0, SWIPE), seen = popular.slice(0, FEW);
  const amongFriends = friends.filter((l) => !here.includes(l) && !seen.includes(l)).slice(0, SWIPE);
  // What you can still follow; what you follow already stands under "See all".
  const nearby = [...here, ...parts.filter((l) => l.open)], nearbyNow = (nearby.length ? nearby : parts).slice(0, SWIPE);
  const whole = tab === "friends" ? friends : popular;
  // A theme shows all its lists by category, what is near you first in each.
  const groups = new Map<string, ExploreList[]>();
  const nested = new Map<string, ExploreList[]>();
  if (theme && !tab) for (const l of [...here, ...popular.filter(isList)]) {
    // Following the bigger list, or without it here, the smaller one stands by itself.
    if (l.partOf && popular.some((x) => isList(x) && x.id === l.partOf)) { nested.set(l.partOf, [...(nested.get(l.partOf) ?? []), l]); continue; }
     const k = asCategory(l.under) ?? ""; groups.set(k, [...(groups.get(k) ?? []), l]); }
  const all = [...groups], apart = all.filter(([k, lists]) => k && (lists.length > 1 || groups.size === 1)), rest = all.filter((g) => !apart.includes(g)).flatMap((g) => g[1]);
  const nothing = <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>Nothing new to follow here.</p>;

  return (
    <div className="mt-3 desk:mt-5 desk:grid desk:grid-cols-[150px_minmax(320px,440px)_1fr] desk:gap-6">
      {chips}
      <section className="desk:[&>:first-child]:mt-0">
        {map && <p className="mt-3 text-sm text-mut">This has no spot on the map, so you see lists.</p>}
        {!tab && !theme && (
          <>
            {city && nearbyNow.length > 0 && <Few title={`Nearby in ${city.name}`} all={href(null, "nearby")}>{nearbyNow.map(either)}</Few>}
            {!city && <p className="mt-3"><LocateButton known={false}>See what&rsquo;s near you</LocateButton></p>}
            {popularNow.length > 0 && <Few title="Popular" all={href(null, "popular")}>{popularNow.map(either)}</Few>}
            {amongFriends.length > 0 && <Few title="Friends" all={href(null, "friends")}>{amongFriends.map((l) => row(l))}</Few>}
            <FriendsNews news={news} />
            <LocateQuietly known={city?.from === "phone"} />
            {here.length + parts.length + popular.length + friends.length === 0 && nothing}
          </>
        )}
        {theme && !tab && (
          <>
            {/* A heading for a category with several lists; those with one stand together. With one category the theme says it already: "Films" under Films. */}
            {apart.map(([k, lists]) => (
              <section key={k} aria-label={headingOf(k)} className={groups.size > 1 ? "" : "mt-4"}>
                {groups.size > 1 && <h2 className="mb-2 mt-4 heading">{headingOf(k)}</h2>}
                <ul className={CARD}>{lists.flatMap((l) => [row(l), ...insideOf(l)])}</ul>
              </section>
            ))}
            {rest.length > 0 && (
              <section aria-label="More lists" className={apart.length ? "" : "mt-4"}>
                {apart.length > 0 && <h2 className="mb-2 mt-4 heading">More in {theme.name}</h2>}
                <ul className={CARD}>{rest.flatMap((l) => [row(l, true), ...insideOf(l)])}</ul>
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
                        <span className="min-w-0 flex-1 py-2"><FitName name={l.name} />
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
          <div className="mt-1.5 rounded-card border border-edge bg-card px-4 py-4">
            <p className="font-medium">See lists for where you are</p>
            <p className="mt-1 text-sm text-mut">Only used to find your city, never kept</p>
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
            {tab === "friends" ? "Nothing new from friends" : "Nothing new to follow here."}
          </p>
        ))}
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone && <Suspense key={pick} fallback={<LoadingList />}><OpenList slug={pick} sp={sp} /></Suspense>}
      </section>
    </div>
  );
}

/**
 * One part of the overview, and a heading that opens it whole. A computer shows the first rows as one card. On a phone every
 * three rows are a card, and the edge of the next one says that there is more to swipe to (Alex, 29 Dec 2026).
 */
function Few({ title, all, children }: { title: string; all: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mt-1.5 desk:mt-4">
      <Link href={all} aria-label={`${title}, see all`} className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="min-w-0 truncate heading desk:text-[22px]">{title}</h2>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-acc">See all<CaretRight size={14} weight="bold" aria-hidden /></span>
      </Link>
      <ul className="cards-of-three">{children}</ul>
    </section>
  );
}

/** The list looked inside on a computer. Streams on its own so the lists show at once. */
async function OpenList({ slug, sp }: { slug: string; sp: SP }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-edge bg-card/70 p-6"><ListView list={list} ours={await oursInfo(list)} compact /></div> : null;
}
