// Somebody taps "Add friend" without an account. What they tapped is kept on this device until they are signed in, so it needs
// no second tap. The address alone never asks anybody: else a link somebody made could send a request for you.
const KEY = "ask-later", FOR = 30 * 60_000;

/** `who`: the page they tapped it on. */
export function askLater(who: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ who, at: Date.now() })); } catch { /* No storage: they tap once more. */ }
}

/** Did they tap it here, just now? Once only. */
export function takeAsk(who: string): boolean {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as { who?: string; at?: number } | null;
    if (kept?.who !== who) return false;
    localStorage.removeItem(KEY);
    return Date.now() - (kept.at ?? 0) < FOR;
  } catch { return false; }
}
