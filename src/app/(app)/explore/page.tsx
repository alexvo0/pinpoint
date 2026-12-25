import { Suspense } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr";
import { Peek } from "@/components/peek";
import { getExplore, getList, getQuickLists, getUser, listOpts, search, type CityPart, type ExploreList, type ExploreTab, type QuickList, type SearchList } from "@/lib/data";
import { FriendsNews } from "@/components/friends-news";
import { getFriendsNews } from "@/lib/profile";
import { onPhone } from "@/lib/phone";
import { category, countWord, plural } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { CountRing } from "@/components/progress";
import { listHref, partKey, partQuery } from "@/lib/list-parts";
import { ListName } from "@/components/list-name";
import { FollowRow } from "@/components/follow-plus";
import { LocateButton, LocateQuietly } from "@/components/locate-button";
import { ListView } from "@/components/list-view";
import { ExploreShell } from "@/components/explore/shell";
import { MapFirst, type MapRow } from "@/components/explore/map-first";
import { SearchResults } from "@/components/explore/search-results";
import { MAP_COOKIE } from "@/lib/explore";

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

/** "in the Netherlands", "in Cape Town". */
const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);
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
    <ExploreShell q={q} category={cat ? { key: cat, label: plural(cat, 2) } : null} base={href(theme, tab)} {...quick} map={map} now={`${theme}-${tab}`}>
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
        things: placed.map((h) => ({ id: h.id, name: h.name, slug: h.slug, type: h.type, year: null, place: null, done: h.done, logged: h.logged, rating: null, via: null })),
      },
    }] : [];
    const lists: MapRow[] = found.lists.filter((l) => !l.flat).map((l) => ({
      key: l.key, listId: l.id, part: l.part?.id ?? null, name: l.name, sub: `${l.part ? `${l.part.name}, ` : ""}${l.done.toLocaleString("en")} of ${l.total.toLocaleString("en")} ${countWord(l.categoryKey)}`,
      code: l.part?.code ?? null, href: l.href, categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: l.categoryKey === "country" && !l.part, done: l.done, given: null,
    }));
    const rows = found.best ? [...things, ...lists] : [...lists, ...things];
    // "Cars" is a list without places: then the race tracks alone would be a strange answer.
    if (rows.length && (found.best || !found.lists[0]?.flat)) return <MapFirst key={q} rows={rows} top={sp.maplook === "top"} />;
  }
  // On a computer the list you pick opens beside the results, or only that part of it.
  const same = (l: SearchList) => l.slug === sp.l && (l.part ? sp[l.part.fact ? "fact" : "part"] === partKey(l.part) : !sp.part && !sp.fact);
  const open = typeof sp.l === "string" ? found.lists.find(same) ?? null : found.lists[0] ?? null;
  const chosen = typeof sp.l === "string" ? sp.l : open?.slug ?? null;
  const beside: SP = typeof sp.l === "string" || !open?.part ? sp : { ...sp, ...partQuery(partKey(open.part)) };
  return (
    <div className="desk:mt-5 desk:grid desk:grid-cols-[minmax(320px,560px)_1fr] desk:gap-6">
      <div className="[&>:first-child]:mt-4 desk:[&>:first-child]:mt-0">
        {map && <p className="px-1 text-sm text-mut">This has no spot on the map, so you see lists.</p>}
        <SearchResults q={q} cat={cat} found={found} href={(c) => to({ c })} pick={{ chosen: open?.key ?? null, href: (l) => to({ l: l.slug, ...(l.part && partQuery(partKey(l.part))) }) }} />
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
  const [{ themes, theme, city, here, parts, popular, friends, yours }, phone, user, news, quick] = await Promise.all([getExplore(themeKey, tab), onPhone(), getUser(),
    !map && !themeKey && (!tab || tab === "friends") ? getFriendsNews() : [], getQuickLists()]);
  const types = quick.lists.filter((l) => l.type);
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
  if (map) {
    const line = (done: number, text: string) => `${text}${done > 0 ? `, ${done} of yours count` : ""}`;
    const ofList = (l: ExploreList): MapRow => ({
      key: l.id, listId: l.id, part: null, name: short(l), sub: line(l.done, `${l.total.toLocaleString("en")} ${plural(l.categoryKey, l.total)}`), code: null, href: `/l/${l.slug}`,
      categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: l.categoryKey === "country", done: l.done, given: null,
    });
    // What is near you first, then the rest of the world.
    const rows = [...here.map(ofList), ...(tab && tab !== "nearby" ? [] : parts.map((l): MapRow => ({
      key: `${l.id}-${l.partId}`, listId: l.id, part: l.partId, name: l.name, sub: line(l.done, `${l.total.toLocaleString("en")} in ${inPlace(l.place)}`), code: null, href: l.href,
      categoryKey: l.categoryKey, look: l.look, mark: l.mark, shapes: false, done: l.done, given: null,
    }))), ...[...yours, ...(tab === "friends" ? friends : popular)].filter((l) => !l.flat).map(ofList)].slice(0, MAP_ROWS);
    if (rows.length) return <div className="mt-2 desk:mt-4">{chips}<LocateQuietly known={city?.from === "phone"} /><MapFirst key={`${tk}-${tab}`} rows={rows} chips={!!chips} top={sp.maplook === "top"} /></div>;
  }
  const pick = typeof sp.l === "string" ? sp.l : (here[0] ?? popular[0] ?? friends[0] ?? yours[0])?.slug;

  const pad = tab ? "py-3" : "py-1.5 desk:py-3", lines = tab ? "line-clamp-2" : "line-clamp-1 desk:line-clamp-2";
  const row = (l: ExploreList) => (
    <FollowRow key={l.id} listId={l.id} name={l.name} long={l.total > 4000}>
      <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
      <Peek listId={l.id} slug={l.slug} name={l.name} categoryKey={l.categoryKey} look={l.look} signedIn={!!user}
        sub={`${l.total.toLocaleString("en")} ${plural(l.categoryKey, l.total)}${l.done > 0 ? `, ${l.done} of yours count` : ""}`}
        tile={<CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} size={44} />}
        className={`min-w-0 flex-1 ${pad} desk:hidden`}>
        <span className={`${lines} text-base font-medium leading-snug`}>{short(l)}</span>
        <span className="text-sm text-mut">{l.mine && "Your own list, "}{l.total.toLocaleString("en")} {plural(l.categoryKey, l.total)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
      </Peek>
      <Link href={href(tk, tab, l.slug)} scroll={false} className={`hidden min-w-0 flex-1 py-3 desk:block ${pick === l.slug ? "text-acc" : ""}`}>
        <span className={`${lines} text-base font-medium leading-snug`}>{short(l)}</span>
        <span className="text-sm text-mut">{l.mine && "Your own list, "}{l.total.toLocaleString("en")} {plural(l.categoryKey, l.total)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
      </Link>
    </FollowRow>
  );
  const part = (l: CityPart) => (
    <li key={l.id} className="border-b border-line last:border-b-0">
      <Link href={l.href} className={`flex ${tab ? "min-h-[62px]" : "min-h-14 desk:min-h-[62px]"} items-center gap-3.5 px-4 ${pad} hover:bg-bg`}>
        <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
        <span className="min-w-0 flex-1">
          <span className={`${lines} text-base font-medium leading-snug`}>{l.name}</span>
          <span className="text-sm text-mut">{l.total.toLocaleString("en")} in {inPlace(l.place)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
        </span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </Link>
    </li>
  );
  // Its largest parts by type stand below a list in its theme ("Ferrari cars" below Cars); the rest unfolds.
  const typeRow = (t: QuickList) => (
    <li key={t.type!.id} className="border-b border-line last:border-b-0">
      <Link href={listHref(t.slug, t.type)} className="flex min-h-14 items-center gap-3.5 py-1.5 pl-9 pr-4 hover:bg-bg">
        <CategoryTile categoryKey={t.categoryKey} look={t.look} size={32} />
        <span className="min-w-0 flex-1"><ListName name={t.name} part={null} scope={{ name: `Part of ${t.type!.list}`, code: null }} total={`${t.total.toLocaleString("en")} ${plural(t.categoryKey, t.total)}`} /></span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </Link>
    </li>
  );
  const typesOf = (id: string) => {
    const all = types.filter((t) => t.type!.listId === id), few = all.length > FEW + 1 ? FEW : all.length;
    return [...all.slice(0, few).map(typeRow), ...(all.length > few ? [
      <li key={`${id}-more`} className="border-b border-line last:border-b-0">
        <details className="group/more">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 pl-9 pr-4 text-[15px] font-medium text-acc [&::-webkit-details-marker]:hidden">
            {all.length - few} more parts of {all[0].type!.list}<CaretDown size={16} className="transition-transform group-open/more:rotate-180" aria-hidden /></summary>
          <ul className="border-t border-line">{all.slice(few).map(typeRow)}</ul>
        </details>
      </li>] : [])];
  };
  // The overview shows a list once: near you first, then popular, then among friends.
  const popularNow = popular.slice(0, FEW);
  const amongFriends = friends.filter((l) => !here.includes(l) && !popularNow.includes(l)).slice(0, FEW);
  const whole = tab === "friends" ? friends : popular;
  // A theme shows all its lists by category, what is near you first in each.
  const groups = new Map<string, ExploreList[]>();
  if (theme && !tab) for (const l of [...here, ...popular]) groups.set(l.under ?? "", [...(groups.get(l.under ?? "") ?? []), l]);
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
                {here.slice(0, FEW).map(row)}
                {parts.slice(0, Math.max(0, FEW - here.length)).map(part)}
              </Few>
            )}
            {!city && <p className="mt-3 px-1"><LocateButton known={false}>See what&rsquo;s near you</LocateButton></p>}
            {popularNow.length > 0 && <Few title="Popular" all={href(null, "popular")}>{popularNow.map(row)}</Few>}
            {amongFriends.length > 0 && <Few title="Friends" all={href(null, "friends")}>{amongFriends.map(row)}</Few>}
            <FriendsNews news={news} big />
            <LocateQuietly known={city?.from === "phone"} />
            {here.length + parts.length + popular.length + friends.length === 0 && nothing}
          </>
        )}
        {theme && !tab && (
          <>
            {[...groups].map(([k, lists]) => (
              <section key={k} aria-label={plural(k, 2)}>
                <h2 className="mb-2 mt-4 px-1 text-sm font-medium text-mut first-letter:uppercase">{plural(k, 2)}</h2>
                <ul className={CARD}>{lists.flatMap((l) => [row(l), ...typesOf(l.id)])}</ul>
              </section>
            ))}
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
                          <span className="block text-sm text-mut">of {l.total.toLocaleString("en")} {countWord(l.categoryKey)}</span></span>
                        <CountRing done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} />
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
            {here.length > 0 && <ul className={`${CARD} mt-1.5`}>{here.map(row)}</ul>}
            {here.length > 0 && parts.length > 0 && <h2 className={H2}>From bigger lists</h2>}
            {parts.length > 0 && <ul className={`${CARD} ${here.length ? "mt-2" : "mt-1.5"}`}>{parts.map(part)}</ul>}
            {!here.length && !parts.length && <p className={`${CARD} mt-1.5 px-4 py-4 text-sm text-mut`}>{theme ? `Nothing in ${theme.name} here yet.` : "No lists here yet."}</p>}
          </>
        )}
        {tab === "friends" && <FriendsNews news={news} />}
        {(tab === "popular" || tab === "friends") && (whole.length > 0 ? <ul className={`${CARD} mt-1.5`}>{whole.map(row)}</ul> : (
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
