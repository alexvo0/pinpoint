import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { BEEN } from "@/lib/been";
import { Floating } from "./floating";
import { PrivacyLinks } from "@/components/privacy-links";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/** For who has an account, or comes to keep one thing. Somebody new starts at /start, so nobody sees both on the way in (Alex, 30 Dec 2026). */
export default function LoginPage() {
  return (
    <main className="hue-top relative flex min-h-dvh flex-col overflow-hidden px-5 pb-3.5 desk:items-center desk:justify-center">
      <Floating />
      <div className="relative mx-auto flex w-full max-w-sm flex-1 flex-col justify-end pt-[330px] text-center short:pt-[250px] desk:flex-none desk:rounded-[28px] desk:bg-card desk:px-7 desk:pb-4 desk:pt-8 desk:shadow-2xl">
        <Suspense>
          <LoginForm hello={<Suspense fallback={<span className="invisible">Sign in</span>}><Hello /></Suspense>}
            foot={<p className="mt-1.5 flex min-h-11 items-center justify-center text-[15px] text-mut">New here?<Link href="/start" className="inline-flex min-h-11 items-center px-1.5 font-semibold text-acc">Get started</Link></p>} />
        </Suspense>
        <p className="text-sm text-mut"><PrivacyLinks /></p>
      </div>
    </main>
  );
}

/** Only this browser knows that somebody signed in on it before, not who. */
async function Hello() { return (await cookies()).has(BEEN) ? "Welcome back" : "Sign in"; }
