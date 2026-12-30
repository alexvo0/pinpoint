"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

/** "Use my email" below the Google button: a field, then a link in the email that leads to `next`. */
export function EmailLink({ next }: { next: () => string }) {
  const [state, setState] = useState<"closed" | "open" | "busy" | "sent" | "failed">("closed"), [email, setEmail] = useState("");
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim();
    if (!to) return;
    setState("busy");
    const { error } = await createClient().auth.signInWithOtp({ email: to, options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next())}` } });
    setState(error ? "failed" : "sent");
  };
  if (state === "closed") return <button type="button" onClick={() => setState("open")} className="mt-1.5 min-h-11 w-full font-medium text-acc">Use my email</button>;
  if (state === "sent") return <p role="status" className="py-4 text-center font-medium">Check {email.trim()} for a sign-in link.</p>;
  return (
    <form onSubmit={send} className="mt-2.5 grid gap-2.5">
      <input type="email" required autoFocus autoComplete="email" aria-label="Email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-12 min-w-0 rounded-button border border-cl bg-card px-4 text-base placeholder:text-mut" />
      <button type="submit" disabled={state === "busy"} className="min-h-12 rounded-button bg-tint px-4 font-semibold text-tk disabled:opacity-60">Email me a sign-in link</button>
      {state === "failed" && <p role="alert" className="text-center text-sm font-medium text-bad">We couldn’t send the link. Try again.</p>}
    </form>
  );
}
