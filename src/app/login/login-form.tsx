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
      setStatus({ kind: "error", message: "Google sign-in didn't start. Try again, or use your email." });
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
        className="btn min-h-12 rounded-button px-4 text-base font-semibold disabled:opacity-60"
      >
        Continue with Google
      </button>

      <div className="flex items-center gap-3 text-sm text-mut" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <form onSubmit={sendEmailLink} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-mut">
          Email
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            className="min-h-12 rounded-tabs border border-cl bg-card px-3.5 text-base font-normal text-ink placeholder:text-mut"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 rounded-button bg-tint px-4 text-base font-semibold text-tk disabled:opacity-60"
        >
          Email me a sign-in link
        </button>
      </form>

      <p role="status" aria-live="polite" className="min-h-6 text-sm">
        {status.kind === "sent" && `Check ${status.email} for a sign-in link.`}
        {status.kind === "error" && <span className="text-[var(--motor-deep)]">{status.message}</span>}
      </p>
    </div>
  );
}
