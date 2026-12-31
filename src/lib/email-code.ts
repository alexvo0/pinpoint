/** Signing in with a code from an email (Alex, 31 Dec 2026). What was sent stays in this tab, so somebody who went to look in their mail comes back to the same step. */
export const CODE_LENGTH = 6;
/** The seconds between two emails to one address, as in Supabase. */
export const PAUSE = 60;
const KEY = "email-code", HOUR = 3_600_000;

export type Sent = { email: string; /** When the last email went out. */ at: number };

/** The code in what was typed or pasted. After a wrong one the next digit starts a new code. */
export function digits(typed: string, wrong = false): string {
  const all = typed.replace(/\D/g, "");
  return (wrong && all.length > CODE_LENGTH ? all.slice(CODE_LENGTH) : all).slice(0, CODE_LENGTH);
}

type Refused = { status?: number; message?: string } | null;

/** What asking for an email led to. Refused because one went out less than a minute ago is fine: that one is on its way. */
export function afterAsking(error: Refused, email: string, now: number): { sent: Sent } | { says: string } {
  if (!error) return { sent: { email, at: now } };
  const wait = error.status === 429 ? /after (\d+) second/.exec(error.message ?? "") : null;
  if (wait) return { sent: { email, at: now - Math.max(0, PAUSE - Number(wait[1])) * 1000 } };
  if (error.status === 429) return { says: "Too many emails just now. Try again in an hour." };
  if (error.status === 400 || error.status === 422) return { says: "That address doesn’t work. Check it." };
  return { says: "We couldn’t send the email. Try again." };
}

/** Why a code didn't work. `wrong`: the code itself, so the digits turn red. */
export function afterCode(error: { status?: number }): { wrong: boolean; says: string } {
  if (error.status === 429) return { wrong: false, says: "Too many tries. Wait a few minutes." };
  if (error.status && error.status >= 400 && error.status < 500) return { wrong: true, says: "That code isn’t right. Check the newest email." };
  return { wrong: false, says: "That didn’t get through." };
}

export const waitLeft = (sent: Sent, now: number) => Math.min(PAUSE, Math.max(0, Math.ceil((sent.at + PAUSE * 1000 - now) / 1000)));
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** What is kept in the tab, as text. Nothing once the code can't work any more. */
export function readSent(now = Date.now()): string | null {
  try {
    const text = sessionStorage.getItem(KEY), was = parseSent(text);
    return was && now - was.at < HOUR ? text : null;
  } catch { return null; }
}
export function parseSent(text: string | null): Sent | null {
  try {
    const s = JSON.parse(text ?? "null") as Sent | null;
    return s && typeof s.email === "string" && typeof s.at === "number" ? s : null;
  } catch { return null; }
}
export function keepSent(sent: Sent | null) {
  try { if (sent) sessionStorage.setItem(KEY, JSON.stringify(sent)); else sessionStorage.removeItem(KEY); } catch { /* A browser that keeps nothing: it works until the page closes. */ }
}
