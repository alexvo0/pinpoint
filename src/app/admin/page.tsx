import type { Metadata } from "next";
import { getCategories, getCountries, getDrafts, getQueue } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ReviewQueue } from "@/components/admin/review";

export const metadata: Metadata = { title: "To review" };

export default function ReviewPage() {
  return <AdminPage load={async () => {
    const [queue, categories, countries, drafts] = await Promise.all([getQueue(), getCategories(), getCountries(), getDrafts()]);
    return <ReviewQueue queue={queue} drafts={drafts} categories={categories} countries={countries} />;
  }} />;
}
