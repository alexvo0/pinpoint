import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { BEEN } from "@/lib/been";
import { Floating } from "./floating";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/** For who has an account, or comes to keep one thing. Somebody new starts at /start, so nobody sees both on the way in (Alex, 30 Dec 2026). */
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="hue-top relative flex min-h-dvh flex-col overflow-hidden px-5 pb-3.5 desk:items-center desk:justify-center">
      <Floating />
      <div className="relative mx-auto flex w-full max-w-sm flex-1 flex-col justify-end pt-[330px] text-center short:pt-[250px] desk:flex-none desk:rounded-[28px] desk:bg-card desk:px-7 desk:pb-4 desk:pt-8 desk:shadow-2xl">
        <h1 className="mb-5 font-display text-[33px] font-semibold leading-[1.06] tracking-[-0.03em]"><Suspense fallback={<span className="invisible">Sign in</span>}><Hello /></Suspense></h1>
        <Suspense>
          <LoginForm />
        </Suspense>
        <p className="mt-1.5 flex min-h-11 items-center justify-center text-[15px] text-mut">New here?<Link href="/start" className="inline-flex min-h-11 items-center px-1.5 font-semibold text-acc">Get started</Link><Suspense><Around next={searchParams.then((p) => p.next)} /></Suspense></p>
      </div>
    </main>
  );
}

/** Only this browser knows that somebody signed in on it before, not who. */
async function Hello() { return (await cookies()).has(BEEN) ? "Welcome back" : "Sign in"; }

/** Who comes from a list saw something of ours already and may want to see more first. Somebody new starts with choosing (Alex, 30 Dec 2026). */
async function Around({ next }: { next: Promise<string | string[] | undefined> }) {
  const to = await next;
  return typeof to === "string" && /^\/(l|s|[^/?]+\/l)\/./.test(to) ? <>or<Link href="/explore" className="inline-flex min-h-11 items-center px-1.5 font-semibold text-acc">look around</Link></> : null;
}
