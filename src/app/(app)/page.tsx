import { Suspense, type ComponentProps } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ThisDayLine } from "@/components/this-day";
import { getThisDay } from "@/lib/profile";
import { onPhone } from "@/lib/phone";
import { getHomeLists, getUser, usedThemes, type HomeNumbers } from "@/lib/data";
import { HomeFrame } from "@/components/home-frame";
import { HomeLists } from "@/components/home-lists";
import { HomeLeft, KeptLists, LastHome } from "@/components/last-home";
import { Welcome } from "@/components/welcome";
import { getWelcome } from "@/lib/welcome";
import { FirstStepsCard } from "@/components/first-steps";
import { getFirstSteps } from "@/lib/own-lists-data";
import { Bell } from "@/components/bell";
import { getNewsCount } from "@/lib/news";
import { LoadingRows } from "@/components/loading";
import { DiaryNow, MadeNow, SideColumn, SideLoading, YourMap } from "@/components/home-side";
import { KeptPage, LastPage, Piece } from "@/components/last-page";
import { partQuery } from "@/lib/list-parts";

/** A computer has your lists in the middle and a soft column beside them: your map and your diary. */
const SPLIT = "desk:-mb-10 desk:flex desk:min-h-[calc(100dvh-20px)]", MIDDLE = "desk:min-w-0 desk:flex-1 desk:px-9 desk:pb-10 desk:pt-7 wider:px-14", LISTS = "loose desk:mx-auto desk:max-w-[760px]";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="px-4 pb-16 pt-6 desk:p-0">
      <Suspense fallback={<HomeLoading />}>
        <HomeContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** Your last Home on this device, until the new one is in. */
function HomeLoading() {
  return (
    <div className={SPLIT}>
      <div className={MIDDLE}><section aria-label="Your lists" className={LISTS}><LastHome piece="all"><LoadingRows /></LastHome></section></div>
      <SideColumn><LastPage piece="side"><SideLoading /></LastPage></SideColumn>
    </div>
  );
}

async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const [user, { lists, themes, layout, numbers }, sp, phone, day] = await Promise.all([getUser(), getHomeLists(), searchParams, onPhone(), getThisDay()]);
  // Until 2 Jan 2027 a computer opened a list on Home itself; those addresses lead to its page.
  if (typeof sp.l === "string") {
    const key = typeof sp.part === "string" ? sp.part : typeof sp.fact === "string" ? sp.fact : null;
    redirect(!key ? `/l/${encodeURIComponent(sp.l)}` : sp.own === "1" ? `/l/${encodeURIComponent(sp.l)}/${encodeURIComponent(key)}` : `/l/${encodeURIComponent(sp.l)}?${new URLSearchParams(partQuery(key))}`);
  }
  const home = { lists, themes, layout };

  return (
    <div className={SPLIT}>
      {user && <Suspense><Hello /></Suspense>}
      <div className={MIDDLE}><section aria-labelledby="my-lists" className={LISTS}>
        <HomeLeft>
        <HomeFrame signedIn={!!user} bell={user && <Suspense fallback={<Bell n={0} />}><News /></Suspense>} lists={lists} themes={themes} layout={layout} used={usedThemes().then((x) => [...x])}>
          <Suspense><Steps /></Suspense>
          {day.length > 0 && <div data-day-only><ThisDayLine rows={day} /></div>}
          {!user && (
            <p className="mt-3 text-sm text-mut">
              <Link href="/login" className="font-medium text-acc">Sign in</Link> to keep what you tick.
            </p>
          )}
          <Suspense fallback={<LastHome piece="lists"><HomeLists {...home} /></LastHome>}><KeptLists user={lists.length ? user?.id ?? null : null}><Counted {...home} numbers={numbers} /></KeptLists></Suspense>
        </HomeFrame>
        </HomeLeft>
      </section></div>
      {user && lists.length > 0 && !phone && (
        <SideColumn><Suspense fallback={<LastPage piece="side"><SideLoading /></LastPage>}><KeptPage><Piece name="side"><Beside /></Piece></KeptPage></Suspense></SideColumn>
      )}
    </div>
  );
}

/** Comes in after your lists, so they never wait for it. */
function Beside() {
  return <div className="space-y-6"><YourMap /><Suspense><MadeNow /></Suspense><DiaryNow /></div>;
}

/** The bell with its number, which nothing on Home waits for. */
async function News() { return <Bell n={await getNewsCount()} />; }

/** Somebody new: their photo and username, once. Outside the Home that is kept on this device. */
async function Hello() {
  const w = await getWelcome();
  return w && <Welcome {...w} />;
}

/** Only for who came in through a list of somebody and is still new. */
async function Steps() {
  const steps = await getFirstSteps();
  return steps && <FirstStepsCard steps={steps} />;
}

/** The same lists with their numbers, as soon as those are counted. */
async function Counted({ numbers, ...rest }: Omit<ComponentProps<typeof HomeLists>, "numbers"> & { numbers: Promise<HomeNumbers> }) {
  return <HomeLists {...rest} numbers={await numbers} />;
}
