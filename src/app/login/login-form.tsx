"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";

type Status =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "sent"; email: string }
  | { kind: "error"; message: string };

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const linkFailed = params.get("error") === "link";
  const [status, setStatus] = useState<Status>(
    linkFailed
      ? { kind: "error", message: "That sign-in link has expired or was already used. Try again." }
      : { kind: "idle" },
  );

  const callbackUrl = () =>
    `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function signInWithGoogle() {
    setStatus({ kind: "busy" });
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl() },
    });
    if (error) {
      setStatus({ kind: "error", message: "Google sign-in isn't available yet. Use your email for now." });
    }
  }

  async function sendEmailLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    if (!email) return;
    setStatus({ kind: "busy" });
    const { error } = await createClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl() },
    });
    setStatus(
      error
        ? { kind: "error", message: "We couldn't send the link. Check the address and try again." }
        : { kind: "sent", email },
    );
  }

  const busy = status.kind === "busy";

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={signInWithGoogle}
        disabled={busy}
        className="min-h-12 rounded-xl bg-zinc-900 px-4 text-base font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-zinc-900"
      >
        Continue with Google
      </button>

      <div className="flex items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400" aria-hidden="true">
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-700" />
        or
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-700" />
      </div>

      <form onSubmit={sendEmailLink} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm text-zinc-700 dark:text-zinc-300">
          Email
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            className="min-h-12 rounded-xl border border-zinc-300 bg-transparent px-3 text-base text-zinc-900 dark:border-zinc-600 dark:text-zinc-100"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 rounded-xl border border-zinc-300 px-4 text-base font-semibold disabled:opacity-60 dark:border-zinc-600"
        >
          Email me a sign-in link
        </button>
      </form>

      <p role="status" aria-live="polite" className="min-h-6 text-sm">
        {status.kind === "sent" && `Check ${status.email} for a sign-in link.`}
        {status.kind === "error" && <span className="text-red-700 dark:text-red-400">{status.message}</span>}
      </p>
    </div>
  );
}
