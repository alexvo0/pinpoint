import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/data";
import { getPreview } from "@/lib/own-lists-data";
import { OpenView } from "@/components/open/open-view";

export const metadata: Metadata = { title: "Preview" };

export default function PreviewPage({ params }: PageProps<"/make/[id]/preview">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pt-4 desk:px-6 desk:pt-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Preview params={params} /></Suspense>
    </main>
  );
}

/** Your list as others see it with large photos, before you turn that on. */
async function Preview({ params }: Pick<PageProps<"/make/[id]/preview">, "params">) {
  const [{ id }, user] = await Promise.all([params, getUser()]);
  if (!/^\d{1,18}$/.test(id)) notFound();
  if (!user) redirect(`/login?next=/make/${id}`);
  const list = await getPreview(id);
  if (!list) notFound();
  return <OpenView list={list} preview={`/make/${id}?tab=settings`} />;
}
