/**
 * Holding page. The real screens are designed first (see docs/build-plan.md)
 * and built once their wireframes pass the usability test.
 */
import Link from "next/link";
import { APP_NAME, TAGLINE } from "@/lib/site";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{APP_NAME}</h1>
      <p className="max-w-sm text-base text-zinc-600 dark:text-zinc-400">
        {TAGLINE} Coming soon.
      </p>
      <Link href="/login" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
        Sign in (testers)
      </Link>
    </main>
  );
}
