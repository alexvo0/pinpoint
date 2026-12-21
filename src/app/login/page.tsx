import type { Metadata } from "next";
import { Suspense } from "react";
import { APP_NAME, TAGLINE } from "@/lib/site";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: `Sign in · ${APP_NAME}` };

/**
 * Sign-in groundwork. Layout follows wireframe 11 (low fidelity); the visual
 * design is applied once the look is agreed.
 */
export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 p-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="text-base text-zinc-600 dark:text-zinc-400">
          {TAGLINE} Countries, World Heritage Sites, circuits, stadiums and more.
        </p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Your logs are public by default. You can make any log, or your progress on a list,
        private at any time.
      </p>
    </main>
  );
}
