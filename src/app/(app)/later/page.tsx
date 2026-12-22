import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { CategoryTile } from "@/components/icon";
import { Back } from "@/components/profile/back";
import { Tick } from "@/components/tick";
import { getUser } from "@/lib/data";
import { plural } from "@/lib/categories";
import { getDiary } from "@/lib/profile";

export const metadata: Metadata = { title: "For later" };

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export default function LaterPage({ searchParams }: PageProps<"/later">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <Back href="/me" label="Back to your profile" />
      <h1 className="mt-4 px-1 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">For later</h1>
      <Suspense fallback={<div className="mt-4 h-40 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <LaterContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** What you still want to do, per category. One category is open at a time, the biggest first. */
async function LaterContent({ searchParams }: { searchParams: PageProps<"/later">["searchParams"] }) {
  const [user, sp] = await Promise.all([getUser(), searchParams]);
  if (!user) redirect("/login?next=/later");
  const all = await getDiary({ status: "wishlisted", limit: 0 });
  if (!all.categories.length) {
    return (
      <p className="px-8 py-8 text-center text-sm leading-relaxed text-mut">
        {all.failed ? "This didn't load. Reload to try again." : "Open anything you still want to do, tap Log it and choose the second option, such as Want to go. Then it waits here."}
      </p>
    );
  }
  const open = sp.c === "none" ? null : (all.categories.find((c) => c.key === sp.c) ?? all.categories[0]).key;
  const rows = open ? (await getDiary({ status: "wishlisted", category: open, limit: 500 })).rows : [];
  return (
    <ul className="mt-4 overflow-hidden rounded-card border border-cl bg-card">
      {all.categories.map((c) => {
        const on = c.key === open;
        return (
          <li key={c.key} className="border-b border-line last:border-b-0">
            <Link href={`/later?c=${on ? "none" : c.key}`} replace scroll={false} aria-expanded={on} role="button"
              className="flex min-h-[60px] items-center gap-3.5 px-4 hover:bg-bg focus-visible:-outline-offset-2">
              <CategoryTile categoryKey={c.key} />
              <span className="flex-1 font-medium">{cap(plural(c.key, 2))}</span>
              <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{c.n.toLocaleString("en")}</span>
              <CaretRight size={16} aria-hidden className={`text-mut transition-transform ${on ? "rotate-90" : ""}`} />
            </Link>
            {on && (
              <ul className="ml-[70px] border-t border-line">
                {rows.map((r) => (
                  <li key={r.id} className="flex min-h-14 items-center gap-3 border-b border-line pr-4 last:border-b-0">
                    <Link href={`/e/${r.entityId}/${r.slug}`} className="min-w-0 flex-1 py-2.5">
                      <span className="line-clamp-2 font-medium">{r.name}</span>
                      {r.place && <span className="block truncate text-sm text-mut">{r.place}</span>}
                    </Link>
                    <Tick entityId={r.entityId} done={false} logged={false} name={r.name} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
