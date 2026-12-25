import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/data";
import { getThemes } from "@/lib/admin";
import { getCategoryOptions, getHeadings, getPick, getSource } from "@/lib/own-lists-data";
import { FACT } from "@/lib/list-parts";
import { MakeList } from "@/components/make/make-list";

export const metadata: Metadata = { title: "Make a list" };

export default function MakePage({ searchParams }: PageProps<"/make">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-4 desk:max-w-5xl desk:px-6">
      <h1 className="sr-only">Make a list</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Make searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Make({ searchParams }: Pick<PageProps<"/make">, "searchParams">) {
  const sp = await searchParams;
  const idOf = (v: unknown) => (typeof v === "string" && /^\d{1,18}$/.test(v) ? v : null);
  // add: a thing to start with. from, part, fact: the list to pick from; some: a subset instead of a ranking.
  const id = idOf(sp.add), from = idOf(sp.from), part = from && idOf(sp.part), some = sp.some === "1";
  const fact = from && typeof sp.fact === "string" && FACT.test(sp.fact) ? sp.fact : null;
  const back = id ? `?add=${id}` : from ? `?from=${from}${part ? `&part=${part}` : ""}${fact ? `&fact=${encodeURIComponent(fact)}` : ""}${some ? "&some=1" : ""}` : "";
  if (!(await getUser())) redirect(`/login?next=${encodeURIComponent(`/make${back}`)}`);
  const [options, headings, themes, first, source] = await Promise.all([getCategoryOptions(), getHeadings(), getThemes(), id ? getPick(id) : null, from ? getSource(from, part, fact, some) : null]);
  return <MakeList key={back} options={options} headings={headings} themes={themes} start={first} source={source} />;
}
