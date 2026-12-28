"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { device, isInstalled } from "@/lib/install";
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
  const [byEmail, setByEmail] = useState(false);
  // An iPhone opens links from an email in Safari, and that doesn't sign in the app on the home screen.
  const apart = useSyncExternalStore(() => () => {}, () => isInstalled() && device() === "iphone", () => false);

  return (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        onClick={signInWithGoogle}
        disabled={busy}
        className="btn min-h-[54px] rounded-button px-4 text-[17px] font-semibold disabled:opacity-60"
      >
        Continue with Google
      </button>

      {byEmail ? (
        <form onSubmit={sendEmailLink} className="flex flex-col gap-2.5">
          <input
            type="email"
            name="email"
            required
            autoFocus
            autoComplete="email"
            aria-label="Email"
            placeholder="you@example.com"
            className="min-h-[54px] rounded-button border border-edge bg-card px-4 text-base text-ink placeholder:text-mut"
          />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[54px] rounded-button bg-tint px-4 text-[17px] font-semibold text-tk disabled:opacity-60"
          >
            Email me a sign-in link
          </button>
          {apart && <p className="text-center text-sm text-mut">The link opens in Safari, not in this app. Continue with Google signs you in here.</p>}
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setByEmail(true)}
          className="min-h-[54px] rounded-button border border-edge bg-card px-4 text-[17px] font-semibold"
        >
          Use my email
        </button>
      )}

      <p role="status" aria-live="polite" className="text-center text-sm">
        {status.kind === "idle" && params.get("bye") === "1" && "Your account is deleted."}
        {status.kind === "sent" && `Check ${status.email} for a sign-in link.`}
        {status.kind === "error" && <span className="text-[var(--motor-deep)]">{status.message}</span>}
      </p>
    </div>
  );
}
