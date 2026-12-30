import type { Metadata } from "next";
import { Suspense } from "react";
import { SaveTicked } from "@/components/open/save-ticked";
import { StartFlow } from "@/components/start/flow";
import { getStart } from "@/lib/start-data";
import { getUser } from "@/lib/data";

export const metadata: Metadata = { title: "What do you like to keep track of?", robots: { index: false } };

/** The first minutes: themes, lists, ticks, then Home. Works without an account; signing in comes at the end. */
export default function StartPage() {
  return (
    <main className="hue-top flex min-h-dvh flex-col">
      <Suspense fallback={<div className="mx-auto mt-24 h-80 w-full max-w-xl animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Content /></Suspense>
    </main>
  );
}

async function Content() {
  const [data, user] = await Promise.all([getStart(), getUser()]);
  const flow = <StartFlow {...data} signedIn={!!user} />;
  return user ? <SaveTicked>{flow}</SaveTicked> : flow;
}
