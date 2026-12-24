import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/data";
import { detailLabel } from "@/lib/facts";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your suggestions" };

export default function SuggestionsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
      <h1 className="mb-5 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Your suggestions</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Mine /></Suspense>
    </main>
  );
}

const STATE: Record<string, string> = { open: "We are looking at it", accepted: "Used, thank you", declined: "Not used" };
/** The same for "it is on here twice", where the answer is about two things. */
const DOUBLE: Record<string, string> = { ...STATE, accepted: "One thing now, thank you", declined: "They stay apart" };

async function Mine() {
  if (!(await getUser())) redirect("/login?next=/suggestions");
  const supabase = await createClient();
  const { data } = await supabase.from("suggestions").select("id,kind,field,value,status,reply,entities(id,canonical_name,entity_types(key)),lists(slug,name)").order("id", { ascending: false }).limit(100);
  const rows = (data ?? []) as unknown as {
    id: number; kind: string; field: string | null; value: string; status: string; reply: string | null;
    entities: { id: number; canonical_name: string; entity_types: { key: string } | null } | null; lists: { slug: string; name: string } | null;
  }[];
  if (!rows.length) return <p className="rounded-card border border-cl bg-card px-4 py-8 text-center text-mut">Nothing yet. Tap the three dots on a list or a thing to suggest an edit.</p>;
  return (
    <ul className="overflow-hidden rounded-card border border-cl bg-card">
      {rows.map((r) => (
        <li key={r.id} className="border-b border-line px-4 py-3 last:border-b-0">
          <div className="flex items-baseline justify-between gap-3">
            {r.entities ? <Link href={`/e/${r.entities.id}`} className="min-w-0 truncate font-medium">{r.entities.canonical_name}</Link>
              : <Link href={`/l/${r.lists?.slug ?? ""}`} className="min-w-0 truncate font-medium">{r.lists?.name ?? "A list"}</Link>}
            <span className="shrink-0 text-sm text-mut">{(r.kind === "double" ? DOUBLE : STATE)[r.status]}</span>
          </div>
          <p className="break-words text-mut">{r.kind === "double" && "The same as "}{r.field && `${detailLabel(r.field, r.entities?.entity_types?.key ?? null)}: `}{r.value.split("\n").join(", ")}</p>
          {r.reply && <p className="mt-1.5 break-words rounded-tabs bg-bg px-3 py-2">{r.reply}</p>}
        </li>
      ))}
    </ul>
  );
}
