import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { KeptPage, LastPage } from "@/components/last-page";
import { LoadingRows } from "@/components/loading";
import { NewsList } from "@/components/news-list";
import { PageTop } from "@/components/page-top";
import { getUser } from "@/lib/data";
import { getNews } from "@/lib/news";
import { getFriendsGet } from "@/lib/profile";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <main className="on-sheet mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <PageTop inMenu title="Notifications" back="/" label="Back to Home" />
      <Suspense fallback={<LastPage><LoadingRows rows={4} className="mt-5" /></LastPage>}><KeptPage><Content /></KeptPage></Suspense>
    </main>
  );
}

async function Content() {
  const [user, news, see] = await Promise.all([getUser(), getNews(), getFriendsGet()]);
  if (!user) redirect("/login?next=/notifications");
  if (!news) return <p className="px-5 py-8 text-center text-sm text-mut">This didn&rsquo;t load. Reload to try again.</p>;
  return <NewsList {...news} see={see} />;
}
