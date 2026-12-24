import { Suspense } from "react";
import { TabBar, TopBar } from "@/components/nav";
import { APP_NAME } from "@/lib/site";
import { hasNotices } from "@/lib/own-lists-data";
import { RatingScale } from "@/components/rating";
import { getRatingOutOf, getUser } from "@/lib/data";
import { Toaster } from "@/components/toast";
import { Waiting } from "@/components/waiting";

async function Top() { return <TopBar appName={APP_NAME} news={await hasNotices()} />; }
async function Tabs() { return <TabBar news={await hasNotices()} />; }
async function Unsent() { return <Waiting me={(await getUser())?.id ?? null} />; }

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <RatingScale outOf={getRatingOutOf()}>
      <Suspense fallback={<div className="hidden h-16 desk:block" />}>
        <Top />
      </Suspense>
      {/* The soft colour at the top of every page; a thing has the colour of its own category there. */}
      <div className="hue-top flex-1 pb-28 has-[[data-own-hue]]:bg-none desk:pb-10">{children}</div>
      <Suspense>
        <Tabs />
      </Suspense>
      <Suspense>
        <Unsent />
      </Suspense>
      <Toaster />
    </RatingScale>
  );
}
