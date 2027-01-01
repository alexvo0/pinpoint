"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, EnvelopeSimple } from "@phosphor-icons/react";
import { afterAsking, afterCode, clock, CODE_LENGTH, digits, keepSent, parseSent, readSent, waitLeft, type Sent } from "@/lib/email-code";
import { YourName } from "@/components/open/your-name";
import { createClient } from "@/lib/supabase/client";

/** Signing in by email, for the pop-up and the sign-in page: `sent` is there once an email is on its way, and then `<EmailCode>` takes the place of everything else. */
export function useEmailCode(next: () => string) {
  const [sent, setSent] = useState<Sent | null>(null), [busy, setBusy] = useState(false), [says, setSays] = useState<string | null>(null);
  // Back from their mail on a phone that had closed the page meanwhile.
  useEffect(() => { const t = setTimeout(() => setSent((s) => s ?? parseSent(readSent()))); return () => clearTimeout(t); }, []);
  const put = (s: Sent | null) => { keepSent(s); setSent(s); setSays(null); };
  /** Gives whether an email is on its way. */
  const send = async (email: string) => {
    setBusy(true);
    setSays(null);
    // The address to come back to is for an email that still holds a link.
    const { error } = await createClient().auth.signInWithOtp({ email, options: { emailRedirectTo: callback(next()) } }).catch(() => ({ error: {} }));
    setBusy(false);
    const r = afterAsking(error, email, Date.now());
    if ("says" in r) { setSays(r.says); return false; }
    put(r.sent);
    return true;
  };
  return { sent, busy, says, send, next, other: () => put(null) };
}
export type EmailSignIn = ReturnType<typeof useEmailCode>;

const callback = (next: string) => `${location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

/** The field to sign in by email, open at once: soft violet, so it is no second button beside Google's (Alex, 31 Dec 2026). The arrow lights up with the first letter. */
export function EmailBox({ mail, busy = mail.busy }: { mail: EmailSignIn; busy?: boolean }) {
  const [email, setEmail] = useState("");
  const send = (e: FormEvent) => { e.preventDefault(); if (email.trim() && !busy) void mail.send(email.trim()); };
  return (
    <>
      <form onSubmit={send} className="flex min-h-13 items-center gap-2.5 rounded-button bg-tint pl-4 pr-1.5 text-tk focus-within:outline-2 focus-within:outline-acc">
        <EnvelopeSimple size={20} aria-hidden className="shrink-0" />
        <input type="email" name="email" required autoComplete="email" aria-label="Your email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-13 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-tk" />
        <button type="submit" disabled={busy} aria-label="Email me a code" className={`tap-tall relative inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-60 ${email.trim() ? "bg-done text-white" : "text-tk"}`}><ArrowRight size={20} weight="bold" aria-hidden /></button>
      </form>
      {mail.says && <p role="alert" className="mt-2.5 text-center text-sm font-medium text-bad">{mail.says}</p>}
    </>
  );
}

/** After sending: six boxes for the code, and in as soon as the last digit is there. The heading comes from where it stands. */
export function EmailCode({ mail, sent, heading }: { mail: EmailSignIn; sent: Sent; heading: (says: string) => ReactNode }) {
  const [code, setCode] = useState(""), [state, setState] = useState<"idle" | "busy">("idle"), [no, setNo] = useState<ReturnType<typeof afterCode> | null>(null), [again, setAgain] = useState(false);
  const [nameless, setNameless] = useState(false);
  const [left, setLeft] = useState(() => waitLeft(sent, Date.now())), trying = useRef(false);
  useEffect(() => {
    const look = () => setLeft(waitLeft(sent, Date.now())), t = setInterval(look, 500);
    return () => clearInterval(t);
  }, [sent]);

  // Through the same door as Google, which knows where somebody new begins.
  const on = () => location.assign(callback(mail.next()));
  const check = async (token: string) => {
    if (trying.current) return;
    trying.current = true;
    setState("busy");
    const { error } = await createClient().auth.verifyOtp({ email: sent.email, token, type: "email" }).catch(() => ({ error: {} }));
    trying.current = false;
    if (error) { setState("idle"); return setNo(afterCode(error)); }
    keepSent(null);
    // An email says no name, so who never gave one is asked for it here (Alex, 31 Dec 2026). When this can't be read, Home asks.
    const { data } = await createClient().rpc("my_home_welcome");
    if (data && !data.named) return setNameless(true);
    on();
  };
  const type = (typed: string) => {
    if (trying.current) return;
    const now = digits(typed, !!no?.wrong);
    if (now === code) return;
    setCode(now);
    setNo(null);
    if (now.length === CODE_LENGTH) void check(now);
  };
  const resend = async () => { if (await mail.send(sent.email)) { setCode(""); setNo(null); setAgain(true); } };

  if (nameless) return <YourName heading={heading} onDone={on} onClose={on} />;
  const wrong = !!no?.wrong, says = no?.says ?? mail.says;
  return (
    <div className="text-center">
      {heading("Check your email")}
      <p className="mt-1.5 text-mut [overflow-wrap:anywhere]">We sent a code to {sent.email}</p>
      {/* One field below six drawn boxes, so a phone can fill in the code from the email and pasting works. */}
      <div className={`relative mx-auto mt-5 max-w-sm ${state === "busy" ? "opacity-60" : ""}`}>
        <input autoFocus inputMode="numeric" autoComplete="one-time-code" aria-label={`Code of ${CODE_LENGTH} digits`} aria-invalid={wrong} value={code} onChange={(e) => type(e.target.value)} className="peer absolute inset-0 z-1 w-full cursor-text text-base opacity-0" />
        <div aria-hidden className="grid grid-cols-6 gap-2 peer-focus:[&>[data-at]]:outline-2">
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <span key={i} data-at={i === Math.min(code.length, CODE_LENGTH - 1) ? "" : undefined} className={`flex h-14 items-center justify-center rounded-button bg-tint text-2xl font-semibold tabular-nums outline-acc ${wrong ? "text-bad" : "text-ink"}`}>{code[i] ?? ""}</span>
          ))}
        </div>
      </div>
      <p role={says ? "alert" : "status"} className={`mt-4 text-sm ${says ? "font-medium text-bad" : "text-mut"}`}>{state === "busy" ? "Signing in" : says ?? (again ? "New code sent. Look in your spam folder too." : "Not there? Look in your spam folder.")}</p>
      <div className="mt-1 flex items-center justify-center gap-5 text-[15px] font-semibold">
        {no && !wrong ? <button type="button" onClick={() => void check(code)} className="min-h-11 text-acc">Try again</button>
          : <button type="button" disabled={left > 0 || mail.busy} onClick={() => void resend()} className="min-h-11 tabular-nums text-acc disabled:text-mut">{left > 0 ? `Send again in ${clock(left)}` : "Send again"}</button>}
        <button type="button" onClick={mail.other} className="min-h-11 text-acc">Other email</button>
      </div>
    </div>
  );
}
