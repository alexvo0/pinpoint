import type { Metadata } from "next";
import { getCategories, getQueue } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ReviewQueue } from "@/components/admin/review";

export const metadata: Metadata = { title: "To review" };

export default function ReviewPage() {
  return <AdminPage load={async () => {
    const [queue, categories] = await Promise.all([getQueue(), getCategories()]);
    return <ReviewQueue queue={queue} categories={categories} />;
  }} />;
}
