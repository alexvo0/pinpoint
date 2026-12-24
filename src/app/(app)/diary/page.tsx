import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CategoryIcon } from "@/components/icon";
import { Back } from "@/components/profile/back";
import { DiaryRows } from "@/components/profile/diary-rows";
import { ThisDayCard } from "@/components/this-day";
import { DiarySearch } from "@/components/profile/diary-search";
import { getUser } from "@/lib/data";
import { category, plural } from "@/lib/categories";
import { getDiary, getThisDay, type DiaryRow } from "@/lib/profile";

export const metadata: Metadata = { title: "Diary" };

const PAGE = 100, MOST = 1000;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export default function DiaryPage({ searchParams }: PageProps<"/diary">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <Back href="/me" label="Back to your profile" />
      <h1 className="mt-4 px-1 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Diary</h1>
      <Suspense fallback={<div className="mt-4 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <DiaryContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function DiaryContent({ searchParams }: { searchParams: PageProps<"/diary">["searchParams"] }) {
  const [user, sp] = await Promise.all([getUser(), searchParams]);
  if (!user) redirect("/login?next=/diary");
  const q = typeof sp.q === "string" ? sp.q : "";
  const c = typeof sp.c === "string" && /^[a-z_]{1,40}$/.test(sp.c) ? sp.c : null;
  const limit = Math.min(Math.max(Number(sp.n) || PAGE, PAGE), MOST);
  const [d, day] = await Promise.all([getDiary({ category: c, q, limit }), q || c ? [] : getThisDay()]);

  const href = (change: { c?: string | null; n?: number }) => {
    const next = new URLSearchParams();
    const cat = "c" in change ? change.c : c;
    if (cat) next.set("c", cat);
    if (q) next.set("q", q);
    if (change.n) next.set("n", String(change.n));
    return next.size ? `/diary?${next}` : "/diary";
  };
  const groups = new Map<number | null, DiaryRow[]>();
  for (const r of d.rows) groups.set(r.year, [...(groups.get(r.year) ?? []), r]);
  const inYear = new Map(d.years.map((y) => [y.year, y.n]));
  const chip = (key: string | null, label: string) => (
    <Link key={key ?? "all"} href={href({ c: key })} replace scroll={false} aria-current={c === key ? "true" : undefined}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium ${c === key ? "border-ink bg-ink text-bg" : "border-cl bg-card hover:bg-bg"}`}>
      {key && <CategoryIcon name={category(key).icon} size={18} />}{label}
    </Link>
  );
  return (
    <>
      <DiarySearch q={q} category={c} />
      {d.categories.length > 1 && (
        <nav aria-label="Show only" className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          {chip(null, "All")}
          {d.categories.map((k) => chip(k.key, cap(plural(k.key, 2))))}
        </nav>
      )}
      <ThisDayCard rows={day} />
      {d.rows.length === 0 && (
        <p className="px-5 py-8 text-center text-sm text-mut">
          {d.failed ? "Your diary didn't load. Reload to try again."
            : q || c ? "Nothing with that name in your diary" : "What you log stands here, newest first."}
        </p>
      )}
      {[...groups].map(([year, rows]) => (
        <section key={year ?? "none"} className="mt-6" aria-label={year ? String(year) : "Without a date"}>
          <div className="mb-2.5 flex justify-between px-1 text-sm text-mut">
            <h2 className="font-medium">{year ?? "Without a date"}</h2>
            <span>{(inYear.get(year) ?? rows.length).toLocaleString("en")} {inYear.get(year) === 1 ? "log" : "logs"}</span>
          </div>
          <DiaryRows rows={rows} inYear />
        </section>
      ))}
      {d.matched > d.rows.length && (limit < MOST
        ? <Link href={href({ n: Math.min(limit + PAGE * 2, MOST) })} replace scroll={false}
            className="mt-4 flex min-h-12 items-center justify-center rounded-card border border-cl bg-card font-medium text-acc">Show more</Link>
        : <p className="mt-4 text-center text-sm text-mut">These are your last {MOST.toLocaleString("en")}. Search to find older ones.</p>)}
    </>
  );
}
