import { Suspense } from "react";
import { Going } from "@/components/going";
import { DetailsHost } from "@/components/details-link";
import { LogHost } from "@/components/log-host";
import { TabBar, TopBar } from "@/components/nav";
import { APP_NAME } from "@/lib/site";
import { FILL_SCRIPT } from "@/lib/last-home";
import { getNewsCount } from "@/lib/news";
import { RatingScale } from "@/components/rating";
import { getMyProfile, getRatingOutOf, getUser } from "@/lib/data";
import { Toaster } from "@/components/toast";
import { WayQuestion } from "@/components/way-sheet";
import { Waiting } from "@/components/waiting";
import { PAGE_SCRIPT } from "@/lib/last-page";

/** Straight to your own page. Through /me the browser loaded that page twice, the second time from scratch. */
async function me() {
  const [news, p] = await Promise.all([getNewsCount(), getMyProfile()]);
  return { news: news > 0, me: p?.username ? `/u/${p.username}` : "/me" };
}
async function Top() { return <TopBar appName={APP_NAME} {...await me()} />; }
async function Tabs() { return <TabBar {...await me()} />; }
async function Unsent() {
  const me = (await getUser())?.id ?? null;
  return <><Waiting me={me} /><LogHost signedIn={!!me} />{me && <DetailsHost />}</>;
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <RatingScale outOf={getRatingOutOf()}>
      <script dangerouslySetInnerHTML={{ __html: FILL_SCRIPT + PAGE_SCRIPT }} />
      <Suspense fallback={<div className="hidden h-16 desk:block" />}>
        <Top />
      </Suspense>
      {/* The soft colour at the top of every page; a thing has the colour of its own category there. */}
      <div className="hue-top flex-1 pb-28 has-[[data-own-hue]]:bg-none desk:pb-10">{children}</div>
      {/* The same tabs, without the dot for news: they are there before anything is read. */}
      <Suspense fallback={<Suspense><TabBar news={false} me="/me" /></Suspense>}>
        <Tabs />
      </Suspense>
      <Suspense>
        <Unsent />
      </Suspense>
      <Suspense><Going /></Suspense>
      <Toaster />
      <WayQuestion />
    </RatingScale>
  );
}
