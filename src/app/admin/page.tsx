import type { Metadata } from "next";
import { getCategories, getCountries, getQueue } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ReviewQueue } from "@/components/admin/review";

export const metadata: Metadata = { title: "To review" };

export default function ReviewPage() {
  return <AdminPage load={async () => {
    const [queue, categories, countries] = await Promise.all([getQueue(), getCategories(), getCountries()]);
    return <ReviewQueue queue={queue} categories={categories} countries={countries} />;
  }} />;
}
