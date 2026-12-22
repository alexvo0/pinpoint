import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/data";
import { getCategoryOptions } from "@/lib/own-lists-data";
import { MakeList } from "@/components/make/make-list";

export const metadata: Metadata = { title: "Make a list" };

export default function MakePage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-4 desk:px-6">
      <h1 className="sr-only">Make a list</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Make /></Suspense>
    </main>
  );
}

async function Make() {
  if (!(await getUser())) redirect("/login?next=/make");
  return <MakeList options={await getCategoryOptions()} />;
}
