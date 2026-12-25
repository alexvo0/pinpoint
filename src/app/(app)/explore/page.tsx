import { Suspense } from "react";
import Link from "next/link";
import { CaretRight, X } from "@phosphor-icons/react/dist/ssr";
import { Peek } from "@/components/peek";
import { getExplore, getList, getUser, listOpts, type CityPart, type ExploreList, type ExploreTab } from "@/lib/data";
import { FriendsNews } from "@/components/friends-news";
import { getFriendsNews } from "@/lib/profile";
import { onPhone } from "@/lib/phone";
import { plural } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { FollowRow } from "@/components/follow-plus";
import { SearchLink } from "@/components/search-link";
import { LocateButton, LocateQuietly } from "@/components/locate-button";
import { NewListIcon } from "@/components/new-list-icon";
import { ListView } from "@/components/list-view";

export const metadata = { title: "Explore" };

const TABS: { key: ExploreTab; label: string }[] = [
  { key: "nearby", label: "Nearby" }, { key: "popular", label: "Popular" }, { key: "friends", label: "Friends" },
];

const CARD = "overflow-hidden rounded-card border border-cl bg-card";
/** How many rows of each the overview shows. A phone shows the first two, so all three parts fit on its screen. */
const FEW = 4;
const H2 = "mt-5 px-1 text-sm font-medium text-mut";

/** "in the Netherlands", "in Cape Town". */
const inPlace = (name: string) => (/^(Netherlands|United |Philippines|Bahamas|Gambia|Maldives|District of)/.test(name) ? `the ${name}` : name);

export default function Explore({ searchParams }: PageProps<"/explore">) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Explore</h1>
        <Link href="/make" aria-label="Make your own list" title="Make your own list" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-cl bg-card"><NewListIcon size={23} /></Link>
      </div>
      <SearchLink />
      <Suspense fallback={<div className="mt-5 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <ExploreContent searchParams={searchParams} />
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

async function ExploreContent({ searchParams }: { searchParams: PageProps<"/explore">["searchParams"] }) {
  const sp = await searchParams;
  const themeKey = typeof sp.theme === "string" ? sp.theme : null;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? null;
  const [{ themes, theme, city, here, parts, popular, friends }, phone, user, news] = await Promise.all([getExplore(themeKey, tab), onPhone(), getUser(),
    !themeKey && (!tab || tab === "friends") ? getFriendsNews() : []]);
  const pick = typeof sp.l === "string" ? sp.l : (here[0] ?? popular[0] ?? friends[0])?.slug;
  const tk = theme?.key ?? null;

  const chip = (on: boolean) => `tap-tall inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-4 text-[15px] font-medium ${on ? "bg-ink text-bg" : "bg-card border border-cl text-ink"}`;

  // The heading already names the city, so "Top museums in Amsterdam" is "Top museums" below it.
  const short = (l: ExploreList) => (city && here.includes(l) && l.name.endsWith(` in ${city.name}`) ? l.name.slice(0, -` in ${city.name}`.length) : l.name);
  const pad = tab ? "py-3" : "py-1.5 desk:py-3", lines = tab ? "line-clamp-2" : "line-clamp-1 desk:line-clamp-2";
  const row = (l: ExploreList) => (
    <FollowRow key={l.id} listId={l.id} name={l.name} long={l.total > 4000}>
      <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
      <Peek listId={l.id} slug={l.slug} name={l.name} categoryKey={l.categoryKey} look={l.look} signedIn={!!user}
        sub={`${l.total.toLocaleString("en")} ${plural(l.categoryKey, l.total)}${l.done > 0 ? `, ${l.done} of yours count` : ""}`}
        tile={<CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} size={44} />}
        className={`min-w-0 flex-1 ${pad} desk:hidden`}>
        <span className={`${lines} text-base font-medium leading-snug`}>{short(l)}</span>
        <span className="text-sm text-mut">{l.mine && "Your own list, "}{l.total} {plural(l.categoryKey, l.total)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
      </Peek>
      <Link href={href(tk, tab, l.slug)} scroll={false} className={`hidden min-w-0 flex-1 py-3 desk:block ${pick === l.slug ? "text-acc" : ""}`}>
        <span className={`${lines} text-base font-medium leading-snug`}>{short(l)}</span>
        <span className="text-sm text-mut">{l.mine && "Your own list, "}{l.total} {plural(l.categoryKey, l.total)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
      </Link>
    </FollowRow>
  );
  const part = (l: CityPart) => (
    <li key={l.id} className="border-b border-line last:border-b-0">
      <Link href={l.href} className={`flex ${tab ? "min-h-[62px]" : "min-h-14 desk:min-h-[62px]"} items-center gap-3.5 px-4 ${pad} hover:bg-bg`}>
        <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
        <span className="min-w-0 flex-1">
          <span className={`${lines} text-base font-medium leading-snug`}>{l.name}</span>
          <span className="text-sm text-mut">{l.total} in {inPlace(l.place)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
        </span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </Link>
    </li>
  );
  // The overview shows a list once: near you first, then among friends, then popular.
  const amongFriends = friends.filter((l) => !here.includes(l)).slice(0, FEW);
  const popularToo = popular.filter((l) => !amongFriends.includes(l)).slice(0, FEW);
  const whole = tab === "friends" ? friends : popular;

  return (
    <div className="mt-3 desk:mt-4 desk:grid desk:grid-cols-[180px_minmax(320px,440px)_1fr] desk:gap-6">
      {themes.length > 0 && (
        <nav aria-label="Themes" className="-mx-4 -mt-1 flex gap-2 overflow-x-auto px-4 py-1 desk:mx-0 desk:flex-col desk:px-0">
          <Link href={href(null, tab)} className={chip(!tk)} aria-current={!tk ? "page" : undefined}>All</Link>
          {themes.map((t) => (
            <Link key={t.key} href={href(t.key, tab)} className={chip(tk === t.key)} aria-current={tk === t.key ? "page" : undefined}>{t.name}</Link>
          ))}
        </nav>
      )}
      <section className="mt-2.5 desk:mt-0">
        <nav className="flex rounded-tabs bg-segb p-1" aria-label="Show">
          {TABS.map((t) => (
            <Link key={t.key} href={href(tk, tab === t.key ? null : t.key)} aria-current={tab === t.key ? "true" : undefined}
              aria-label={tab === t.key ? `${t.label}, back to the overview` : undefined}
              className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-[11px] text-[15px] font-medium ${tab === t.key ? "bg-sel shadow-sm" : "text-mut"}`}>
              {t.label}{tab === t.key && <X size={13} weight="bold" className="text-mut" aria-hidden />}
            </Link>
          ))}
        </nav>
        {!tab && (
          <>
            <LocateQuietly known={city?.from === "phone"} />
            {city && here.length + parts.length > 0 && (
              <Few title={`Nearby in ${city.name}`} all={href(tk, "nearby")}>
                {here.slice(0, FEW).map(row)}
                {parts.slice(0, Math.max(0, FEW - here.length)).map(part)}
              </Few>
            )}
            {popularToo.length > 0 && <Few title="Popular" all={href(tk, "popular")}>{popularToo.map(row)}</Few>}
            {amongFriends.length > 0 && <Few title="Friends" all={href(tk, "friends")}>{amongFriends.map(row)}</Few>}
            <FriendsNews news={news} big />
            {here.length + parts.length + popular.length + friends.length === 0 && <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>Nothing new to follow here.</p>}
          </>
        )}
        {tab === "nearby" && (city ? (
          <div className="mt-3 flex min-h-11 items-center justify-between gap-3 px-1">
            <h2 className="font-display text-[22px] font-semibold tracking-[-0.03em]">In {city.name}</h2>
            <LocateButton known={city.from === "phone"}>{city.from === "phone" ? "Look again" : "Use my location"}</LocateButton>
          </div>
        ) : (
          <div className="mt-4 rounded-card border border-cl bg-card px-4 py-4">
            <p className="font-medium">See lists for where you are</p>
            <p className="mt-1 text-sm text-mut">Your location is only used to find the city. It isn&rsquo;t kept.</p>
            <div className="mt-3"><LocateButton known={false} className="btn inline-flex items-center gap-2 px-5 disabled:opacity-60">Use my location</LocateButton></div>
          </div>
        ))}
        {tab === "nearby" && city && (
          <>
            {here.length > 0 && <ul className={`${CARD} mt-1.5`}>{here.map(row)}</ul>}
            {here.length > 0 && parts.length > 0 && <h2 className={H2}>From bigger lists</h2>}
            {parts.length > 0 && <ul className={`${CARD} ${here.length ? "mt-2" : "mt-1.5"}`}>{parts.map(part)}</ul>}
            {!here.length && !parts.length && <p className={`${CARD} mt-1.5 px-4 py-4 text-sm text-mut`}>{theme ? `Nothing in ${theme.name} here yet.` : "No lists here yet."}</p>}
          </>
        )}
        {tab === "friends" && <FriendsNews news={news} />}
        {(tab === "popular" || tab === "friends") && (whole.length > 0 ? <ul className={`${CARD} mt-4`}>{whole.map(row)}</ul> : (
          <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>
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
      <ul className={`${CARD} desk:mt-1.5 max-desk:[&>li]:min-h-14 max-desk:[&>li:nth-child(2)]:border-b-0 max-desk:[&>li:nth-child(n+3)]:hidden`}>{children}</ul>
    </section>
  );
}

/** The list looked inside on a computer. Streams on its own so the lists show at once. */
async function OpenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
