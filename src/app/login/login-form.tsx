"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { EmailBox, EmailCode, useEmailCode } from "@/components/open/email-code";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";

/** The two ways in, or the code once an email is on its way: then nothing else stands there. */
export function LoginForm({ hello, foot }: { /** The heading of the page. */ hello: ReactNode; foot: ReactNode }) {
  const params = useSearchParams(), next = safeNextPath(params.get("next")), mail = useEmailCode(() => next);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState<string | null>(params.get("error") === "link" ? "Signing in didn’t work. Try again." : null);

  async function signInWithGoogle() {
    setBusy(true);
    setFailed(null);
    const { error } = await createClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) { setBusy(false); setFailed("Google sign-in didn’t start. Try again, or use your email."); }
  }

  if (mail.sent) return <div className="pb-4"><EmailCode mail={mail} sent={mail.sent} heading={(says) => <h1 className={HELLO}>{says}</h1>} /></div>;
  return (
    <>
      <h1 className={`mb-5 ${HELLO}`}>{hello}</h1>
      <div>
        <button type="button" onClick={signInWithGoogle} disabled={busy || mail.busy} className="btn mb-2.5 min-h-[54px] w-full rounded-button px-4 text-[17px] font-semibold disabled:opacity-60">Continue with Google</button>
        <EmailBox mail={mail} busy={busy || mail.busy} />
        <p role="status" aria-live="polite" className="mt-2.5 text-center text-sm">
          {failed && !mail.says ? <span className="text-[var(--motor-deep)]">{failed}</span> : params.get("bye") === "1" && "Your account is deleted."}
        </p>
      </div>
      {foot}
    </>
  );
}
const HELLO = "font-display text-[33px] font-semibold leading-[1.06] tracking-[-0.03em]";
