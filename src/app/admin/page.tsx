import type { Metadata } from "next";
import { getCategories, getCountries, getDrafts, getQueue, waitingIn } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ReviewQueue } from "@/components/admin/review";
import { SetWaiting } from "@/components/admin/shell";

export const metadata: Metadata = { title: "To review" };

export default function ReviewPage() {
  return <AdminPage load={async () => {
    const [queue, categories, countries, drafts] = await Promise.all([getQueue(), getCategories(), getCountries(), getDrafts()]);
    return <><SetWaiting n={waitingIn(queue, drafts)} /><ReviewQueue queue={queue} drafts={drafts} categories={categories} countries={countries} /></>;
  }} />;
}
