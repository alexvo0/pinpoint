import type { Metadata } from "next";
import { getCategories, getCountries, getDrafts, getDraftThemes, getThemes, getQueue, getRemovedDrafts, waitingIn } from "@/lib/admin";
import { sharedAnswers } from "@/lib/shared";
import { AdminPage } from "@/components/admin/wait";
import { ReviewQueue } from "@/components/admin/review";
import { SetWaiting } from "@/components/admin/shell";

export const metadata: Metadata = { title: "To review" };

export default function ReviewPage() {
  return <AdminPage load={async () => {
    const [queue, categories, countries, drafts, removed, set, themes, draftThemes] = await Promise.all([getQueue(), getCategories(), getCountries(), getDrafts(), getRemovedDrafts(), sharedAnswers(), getThemes(), getDraftThemes()]);
    return <><SetWaiting n={waitingIn(queue, drafts)} /><ReviewQueue queue={queue} drafts={drafts.map((d) => ({ ...d, themes: draftThemes[d.id] ?? [] }))} themes={themes} removed={removed} categories={categories} countries={countries} set={set} /></>;
  }} />;
}
