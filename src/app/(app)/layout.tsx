import { Suspense } from "react";
import { TabBar, TopBar } from "@/components/nav";
import { APP_NAME } from "@/lib/site";
import { hasNotices } from "@/lib/own-lists-data";
import { Toaster } from "@/components/toast";

async function Top() { return <TopBar appName={APP_NAME} news={await hasNotices()} />; }
async function Tabs() { return <TabBar news={await hasNotices()} />; }

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Suspense fallback={<div className="hidden h-16 desk:block" />}>
        <Top />
      </Suspense>
      <div className="flex-1 pb-28 desk:pb-10">{children}</div>
      <Suspense>
        <Tabs />
      </Suspense>
      <Toaster />
    </>
  );
}
