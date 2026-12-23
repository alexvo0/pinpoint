import { Suspense } from "react";
import Link from "next/link";
import { CaretRight, Plus } from "@phosphor-icons/react/dist/ssr";
import { Peek } from "@/components/peek";
import { getExplore, getList, getUser, listOpts, type ExploreList, type ExploreTab } from "@/lib/data";
import { onPhone } from "@/lib/phone";
import { plural } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { FollowRow } from "@/components/follow-plus";
import { SearchLink } from "@/components/search-link";
import { LocateButton } from "@/components/locate-button";
import { ListView } from "@/components/list-view";

export const metadata = { title: "Explore" };

const TABS: { key: ExploreTab; label: string }[] = [
  { key: "nearby", label: "Nearby" }, { key: "popular", label: "Popular" }, { key: "friends", label: "Friends" },
];

const CARD = "overflow-hidden rounded-card border border-cl bg-card";
const H2 = "mt-5 px-1 text-sm font-medium text-mut";

export default function Explore({ searchParams }: PageProps<"/explore">) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Explore</h1>
        <Link href="/make" aria-label="Make your own list" title="Make your own list" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-bg"><Plus size={20} weight="bold" aria-hidden /></Link>
      </div>
      <SearchLink />
      <Suspense fallback={<div className="mt-5 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <ExploreContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function href(theme: string | null, tab: ExploreTab, l?: string) {
  const p = new URLSearchParams();
  if (theme) p.set("theme", theme);
  if (tab !== "popular") p.set("tab", tab);
  if (l) p.set("l", l);
  const q = p.toString();
  return q ? `/explore?${q}` : "/explore";
}

async function ExploreContent({ searchParams }: { searchParams: PageProps<"/explore">["searchParams"] }) {
  const sp = await searchParams;
  const themeKey = typeof sp.theme === "string" ? sp.theme : null;
  const tab = (TABS.find((t) => t.key === sp.tab)?.key ?? "popular") as ExploreTab;
  const [{ themes, theme, city, here, parts, lists }, phone, user] = await Promise.all([getExplore(themeKey, tab), onPhone(), getUser()]);
  const pick = typeof sp.l === "string" ? sp.l : (here[0] ?? lists[0])?.slug;
  const tk = theme?.key ?? null;

  const chip = (on: boolean) => `inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-4 text-[15px] font-medium ${on ? "bg-ink text-bg" : "bg-card border border-cl text-ink"}`;

  const row = (l: ExploreList) => (
    <FollowRow key={l.id} listId={l.id} name={l.name}>
      <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
      <Peek listId={l.id} slug={l.slug} name={l.name} categoryKey={l.categoryKey} look={l.look} signedIn={!!user}
        sub={`${l.total.toLocaleString("en")} ${plural(l.categoryKey, l.total)}${l.done > 0 ? `, ${l.done} of yours count` : ""}`}
        tile={<CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} size={44} />}
        className="min-w-0 flex-1 py-3 desk:hidden">
        <span className="line-clamp-2 text-base font-medium leading-snug">{l.name}</span>
        <span className="text-sm text-mut">{l.mine && "Your own list, "}{l.total} {plural(l.categoryKey, l.total)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
      </Peek>
      <Link href={href(tk, tab, l.slug)} scroll={false} className={`hidden min-w-0 flex-1 py-3 desk:block ${pick === l.slug ? "text-acc" : ""}`}>
        <span className="line-clamp-2 text-base font-medium leading-snug">{l.name}</span>
        <span className="text-sm text-mut">{l.mine && "Your own list, "}{l.total} {plural(l.categoryKey, l.total)}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
      </Link>
    </FollowRow>
  );

  return (
    <div className="mt-4 desk:grid desk:grid-cols-[180px_minmax(320px,440px)_1fr] desk:gap-6">
      {themes.length > 0 && (
        <nav aria-label="Themes" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 desk:mx-0 desk:flex-col desk:px-0">
          <Link href={href(null, tab)} className={chip(!tk)} aria-current={!tk ? "page" : undefined}>All</Link>
          {themes.map((t) => (
            <Link key={t.key} href={href(t.key, tab)} className={chip(tk === t.key)} aria-current={tk === t.key ? "page" : undefined}>{t.name}</Link>
          ))}
        </nav>
      )}
      <section className="mt-4 desk:mt-0">
        <div className="flex rounded-tabs bg-segb p-1" role="tablist" aria-label="Order">
          {TABS.map((t) => (
            <Link key={t.key} href={href(tk, t.key)} role="tab" aria-selected={tab === t.key}
              className={`flex min-h-10 flex-1 items-center justify-center rounded-[11px] text-[15px] font-medium ${tab === t.key ? "bg-sel shadow-sm" : "text-mut"}`}>
              {t.label}
            </Link>
          ))}
        </div>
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
        {here.length > 0 && (
          <>
            {tab !== "nearby" && <h2 className={H2}>In {city!.name}</h2>}
            <ul className={`${CARD} ${tab === "nearby" ? "mt-1.5" : "mt-2"}`}>{here.map(row)}</ul>
          </>
        )}
        {parts.length > 0 && (
          <>
            {here.length > 0 && <h2 className={H2}>From bigger lists</h2>}
            <ul className={`${CARD} ${here.length ? "mt-2" : "mt-1.5"}`}>
              {parts.map((l) => (
                <li key={l.id} className="border-b border-line last:border-b-0">
                  <Link href={l.href} className="flex min-h-[62px] items-center gap-3.5 px-4 py-3 hover:bg-bg">
                    <CategoryTile categoryKey={l.categoryKey} look={l.look} mark={l.mark} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-base font-medium leading-snug">{l.name}</span>
                      <span className="text-sm text-mut">{l.total} in {city!.name}{l.done > 0 ? `, ${l.done} of yours count` : ""}</span>
                    </span>
                    <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === "nearby" ? city && !here.length && !parts.length && (
          <p className={`${CARD} mt-1.5 px-4 py-4 text-sm text-mut`}>{theme ? `Nothing in ${theme.name} here yet.` : "No lists here yet."}</p>
        ) : lists.length > 0 ? (
          <>
            {here.length > 0 && <h2 className={H2}>Everywhere</h2>}
            <ul className={`${CARD} ${here.length ? "mt-2" : "mt-4"}`}>{lists.map(row)}</ul>
          </>
        ) : here.length === 0 && (
          <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>
            {tab === "friends" ? "Lists that friends follow and you don't will stand here." : "Nothing new to follow here."}
          </p>
        )}
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone && <Suspense key={pick} fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><OpenList slug={pick} sp={sp} /></Suspense>}
      </section>
    </div>
  );
}

/** The list looked inside on a computer. Streams on its own so the lists show at once. */
async function OpenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-cl bg-card/70 p-6"><ListView list={list} compact /></div> : null;
}
