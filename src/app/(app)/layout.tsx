import { Suspense } from "react";
import { Going } from "@/components/going";
import { DetailsHost } from "@/components/details-link";
import { LogHost } from "@/components/log-host";
import { TabBar } from "@/components/nav";
import { Side } from "@/components/side";
import { ALONE } from "@/lib/alone";
import { photoUrl } from "@/lib/images";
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
async function Left() {
  const [news, p] = await Promise.all([getNewsCount(), getMyProfile()]);
  // eslint-disable-next-line react-hooks/purity -- on purpose another one each time this is drawn: then the column asks for your lists again
  return <Side appName={APP_NAME} news={news} at={Date.now()} me={p && { name: p.display_name || p.username, username: p.username, photo: photoUrl(p.avatar_url) }} />;
}
/** Keeps the room of the left column until it is in, except where who has no account gets the page alone. */
const NO_LEFT = `if(!/-auth-token(\\.\\d+)?=./.test(document.cookie)&&${ALONE}.test(location.pathname))document.currentScript.previousElementSibling.remove()`;
async function Tabs() { return <TabBar {...await me()} />; }
async function Unsent() {
  const me = (await getUser())?.id ?? null;
  return <><Waiting me={me} /><LogHost signedIn={!!me} />{me && <DetailsHost />}</>;
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <RatingScale outOf={getRatingOutOf()}>
      <script dangerouslySetInnerHTML={{ __html: FILL_SCRIPT + PAGE_SCRIPT }} />
      <div data-app className="flex flex-1">
        <Suspense fallback={<><div data-side className="hidden w-[76px] shrink-0 desk:block wide:w-[248px] wider:w-[276px]" /><script dangerouslySetInnerHTML={{ __html: NO_LEFT }} /></>}>
          <Left />
        </Suspense>
        {/* The soft colour at the top of every page; a thing has the colour of its own category there. A computer has a white sheet beside the left column instead. */}
        <div data-sheet className="hue-top min-w-0 flex-1 pb-28 has-[[data-own-hue]]:bg-none desk:pb-10">{children}</div>
      </div>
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
