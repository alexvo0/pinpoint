import type { Metadata } from "next";
import { getQueue } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ReviewQueue } from "@/components/admin/review";

export const metadata: Metadata = { title: "To review" };

export default function ReviewPage() {
  return <AdminPage load={async () => <ReviewQueue queue={await getQueue()} />} />;
}
