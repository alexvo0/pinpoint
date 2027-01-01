import { Suspense, type ComponentProps } from "react";
import Link from "next/link";
import { ThisDayLine } from "@/components/this-day";
import { getThisDay } from "@/lib/profile";
import { onPhone } from "@/lib/phone";
import { getHomeLists, getList, getUser, listOpts, usedThemes, type HomeNumbers } from "@/lib/data";
import { HomeFrame } from "@/components/home-frame";
import { HomeLists } from "@/components/home-lists";
import { HomeLeft, KeptLists, LastHome } from "@/components/last-home";
import { Welcome } from "@/components/welcome";
import { getWelcome } from "@/lib/welcome";
import { FirstStepsCard } from "@/components/first-steps";
import { getFirstSteps } from "@/lib/own-lists-data";
import { Bell } from "@/components/bell";
import { getNewsCount } from "@/lib/news";
import { LoadingList, LoadingRows } from "@/components/loading";
import { ListView } from "@/components/list-view";
import { oursInfo } from "@/components/open/ours";
import { partKey, partQuery } from "@/lib/list-parts";

/** On a computer your lists scroll apart from the list beside them, or one you click far down opens out of sight (1 Jan 2027). */
const LEFT = "desk:sticky desk:top-16 desk:-mx-3 desk:-mt-6 desk:h-[calc(100dvh-4rem)] desk:self-start desk:overflow-y-auto desk:overscroll-contain desk:px-3 desk:pb-10 desk:pt-6 desk:[scrollbar-width:thin]";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main>
      <div className="mx-auto max-w-[1400px] px-4 pb-16 pt-6 desk:px-6 desk:pb-0">
        <Suspense fallback={<HomeLoading />}>
          <HomeContent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

/** Your last Home on this device, until the new one is in. */
function HomeLoading() {
  return (
    <div className="desk:grid desk:grid-cols-[minmax(320px,420px)_1fr] desk:gap-8">
      <section aria-label="Your lists" className={LEFT}><LastHome piece="all"><LoadingRows /></LastHome></section>
      <div className="hidden desk:block"><LoadingList /></div>
    </div>
  );
}

async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const [user, { lists, themes, layout, numbers }, sp, phone, day] = await Promise.all([getUser(), getHomeLists(), searchParams, onPhone(), getThisDay()]);
  const top = lists.find((l) => l.onHome);
  const pick = typeof sp.l === "string" ? sp.l : top?.slug;
  // The part you look at, if any: its line below the list is lit then.
  const part = typeof sp.part === "string" ? sp.part : typeof sp.fact === "string" ? sp.fact : typeof sp.l === "string" ? null : (top?.parts?.length === 1 ? partKey(top.parts[0]) : null);
  const home = { lists, themes, layout, pick, part };

  return (
    <div className="desk:grid desk:grid-cols-[minmax(320px,420px)_1fr] desk:gap-8">
      {user && <Suspense><Hello /></Suspense>}
      <section aria-labelledby="my-lists" data-left className={LEFT}>
        <HomeLeft>
        <HomeFrame signedIn={!!user} bell={user && <Suspense fallback={<Bell n={0} />}><News /></Suspense>} lists={lists} themes={themes} layout={layout} used={usedThemes().then((x) => [...x])} chosen={{ pick, part }}>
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
      </section>
      <section className="hidden desk:block" aria-label="Chosen list">
        {pick && !phone ? (
          <Suspense key={pick} fallback={<LoadingList />}><ChosenList slug={pick} sp={part ? { ...sp, ...partQuery(part), ...(typeof sp.l !== "string" && { own: "1" }) } : sp} /></Suspense>
        ) : null}
      </section>
    </div>
  );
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

/** The list chosen on a computer. Streams on its own so the left half shows at once. */
async function ChosenList({ slug, sp }: { slug: string; sp: Record<string, string | string[] | undefined> }) {
  const list = await getList(slug, listOpts(sp));
  return list ? <div className="rounded-map border border-edge bg-card/70 p-6"><ListView list={list} ours={await oursInfo(list)} compact /></div> : null;
}
