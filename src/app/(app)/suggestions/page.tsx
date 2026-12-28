import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoadingRows } from "@/components/loading";
import { PageTop } from "@/components/page-top";
import { getUser } from "@/lib/data";
import { detailLabel } from "@/lib/facts";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your suggestions" };

export default function SuggestionsPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <PageTop title="Your suggestions" back="/settings" label="Back to Settings" />
      <Suspense fallback={<LoadingRows rows={3} className="mt-4" />}><Mine /></Suspense>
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
  if (!rows.length) return <p className="text-balance px-5 py-8 text-center text-sm text-mut">Suggest an edit from the three dots on any list or thing.</p>;
  return (
    <ul className="card mt-4">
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
