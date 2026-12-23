import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { APP_NAME, TAGLINE } from "@/lib/site";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="hue-top flex min-h-dvh flex-col justify-center px-6 py-10">
      <div className="mx-auto flex w-full max-w-sm flex-col gap-7">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[40px] font-semibold leading-none tracking-[-0.03em]">{APP_NAME}</h1>
          <p className="text-mut">{TAGLINE} Countries, World Heritage Sites, circuits, stadiums and more.</p>
        </div>
        <Suspense>
          <LoginForm />
        </Suspense>
        <p className="text-sm text-mut">
          Your friends see what you log. You can make any log, or your progress on a list, private at any time.
        </p>
        <Link href="/explore" className="inline-flex min-h-11 items-center self-start text-sm font-medium text-acc">Look around first</Link>
      </div>
    </main>
  );
}
