import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCategories, getDraft, getDraftThings } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { DraftReview } from "@/components/admin/draft-review";
import { DraftUpdate } from "@/components/admin/draft-update";

export const metadata: Metadata = { title: "Review a list" };

export default function DraftPage({ params }: PageProps<"/admin/drafts/[id]">) {
  return <AdminPage load={async () => {
    const { id } = await params;
    if (!/^\d{1,18}$/.test(id)) notFound();
    const [draft, categories, rest] = await Promise.all([getDraft(id), getCategories(), getDraftThings(id, "rest", 8)]);
    if (!draft) notFound();
    if (draft.kind === "new") return <DraftReview first={draft} rest={rest} categories={categories} />;
    const [added, changed, gone] = await Promise.all((["new", "changed", "gone"] as const).map((show) => getDraftThings(id, show)));
    return <DraftUpdate first={draft} added={added} changed={changed} gone={gone} />;
  }} />;
}
