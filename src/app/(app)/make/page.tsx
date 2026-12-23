import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/data";
import { getThemes } from "@/lib/admin";
import { getCategoryOptions, getPick } from "@/lib/own-lists-data";
import { MakeList } from "@/components/make/make-list";

export const metadata: Metadata = { title: "Make a list" };

export default function MakePage({ searchParams }: PageProps<"/make">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-4 desk:px-6">
      <h1 className="sr-only">Make a list</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Make searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Make({ searchParams }: Pick<PageProps<"/make">, "searchParams">) {
  const { add } = await searchParams;
  const id = typeof add === "string" && /^\d{1,18}$/.test(add) ? add : null;
  if (!(await getUser())) redirect(`/login?next=${encodeURIComponent(id ? `/make?add=${id}` : "/make")}`);
  const [options, themes, first] = await Promise.all([getCategoryOptions(), getThemes(), id ? getPick(id) : null]);
  return <MakeList key={id ?? "new"} options={options} themes={themes} start={first} />;
}
