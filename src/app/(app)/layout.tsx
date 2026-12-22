import { Suspense } from "react";
import { TabBar, TopBar } from "@/components/nav";
import { APP_NAME } from "@/lib/site";
import { Toaster } from "@/components/toast";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Suspense fallback={<div className="hidden h-16 desk:block" />}>
        <TopBar appName={APP_NAME} />
      </Suspense>
      <div className="flex-1 pb-28 desk:pb-10">{children}</div>
      <Suspense>
        <TabBar />
      </Suspense>
      <Toaster />
    </>
  );
}
