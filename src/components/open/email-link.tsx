"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, EnvelopeSimple } from "@phosphor-icons/react";
import { createClient } from "@/lib/supabase/client";

/** The field to sign in by email, open at once: soft violet, so it is no second button beside Google's (Alex, 31 Dec 2026). The arrow lights up with the first letter. */
export function EmailBox({ busy, onSend }: { busy: boolean; onSend: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const send = (e: FormEvent) => { e.preventDefault(); if (email.trim() && !busy) onSend(email.trim()); };
  return (
    <form onSubmit={send} className="flex min-h-13 items-center gap-2.5 rounded-button bg-tint pl-4 pr-1.5 text-tk focus-within:outline-2 focus-within:outline-acc">
      <EnvelopeSimple size={20} aria-hidden className="shrink-0" />
      <input type="email" name="email" required autoComplete="email" aria-label="Your email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-13 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-tk" />
      <button type="submit" disabled={busy} aria-label="Email me a sign-in link" className={`tap-tall relative inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-60 ${email.trim() ? "bg-done text-white" : "text-tk"}`}><ArrowRight size={20} weight="bold" aria-hidden /></button>
    </form>
  );
}

/** Below the Google button of the pop-up: a link in the email leads to `next`. */
export function EmailLink({ next }: { next: () => string }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle"), [sent, setSent] = useState<string | null>(null);
  const send = async (email: string) => {
    setState("busy");
    const { error } = await createClient().auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next())}` } });
    if (error) return setState("failed");
    setSent(email);
  };
  if (sent) return <p role="status" className="py-4 text-center font-medium">Check {sent} for a sign-in link.</p>;
  return (
    <div className="mt-2.5">
      <EmailBox busy={state === "busy"} onSend={(email) => void send(email)} />
      {state === "failed" && <p role="alert" className="mt-2.5 text-center text-sm font-medium text-bad">We couldn’t send the link. Try again.</p>}
    </div>
  );
}
