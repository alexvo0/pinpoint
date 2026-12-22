import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getFollowedLists, getUser } from "@/lib/data";
import { ListName } from "@/components/list-name";
import { CategoryTile } from "@/components/icon";
import { Count, Ring } from "@/components/progress";

export default function Profile({ params }: PageProps<"/u/[username]">) {
  return (
    <main className="hue-top min-h-full">
      <div className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
        <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
          <ProfileContent params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function ProfileContent({ params }: { params: PageProps<"/u/[username]">["params"] }) {
  const { username } = await params;
  const supabase = await createClient();
  const { data: p } = await supabase.from("profiles").select("id,username,display_name,bio").eq("username", username).maybeSingle();
  if (!p) notFound();
  const me = await getUser();
  const mine = me?.id === p.id;
  const lists = mine ? await getFollowedLists() : [];
  return (
    <div>
      <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">{p.display_name || p.username}</h1>
      <p className="mt-1 text-sm text-mut">@{p.username}</p>
      {p.bio && <p className="mt-3 text-base">{p.bio}</p>}
      {mine && (
        <>
          <ul className="mt-6 overflow-hidden rounded-card border border-cl bg-card">
            {lists.map((l) => (
              <li key={l.key} className="border-b border-line last:border-b-0">
                <Link href={l.href} className="flex min-h-[62px] items-center gap-3.5 px-4">
                  <CategoryTile categoryKey={l.categoryKey} />
                  <span className="min-w-0 flex-1"><ListName name={l.name} part={l.part} /></span>
                  <Count done={l.done} total={l.total} />
                  <Ring done={l.done} total={l.total} categoryKey={l.categoryKey} size={32} />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-8 flex items-center gap-6">
            <Link href="/settings" className="min-h-11 text-sm font-medium text-ink underline-offset-4 hover:underline">Settings</Link>
            <form action="/auth/signout" method="post">
              <button className="min-h-11 text-sm font-medium text-mut">Sign out</button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
