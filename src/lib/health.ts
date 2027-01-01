import "server-only";
import { after } from "next/server";

/** From here on an answer counts as slow. note_slip() leaves out anything quicker. */
const SLOW = 1000;
type Why = "time" | "refused" | "away" | "broke";
const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`;

/** How long notes wait for each other. */
const TOGETHER = 1500;
type Note = { what: string; ms: number; why: Why | null };
let waiting: Note[] = [], sending: Promise<void> | null = null;

/**
 * Writes down that an answer was slow or failed: which part of the app, never whose or what was asked. Notes go together,
 * because they come just when the database has a hard time: one question for all of them, not one each.
 */
export function noteSlip(what: string, ms: number, why: Why | null = null): Promise<void> {
  waiting.push({ what, ms: Math.round(ms), why });
  return sending ??= (async () => {
    await new Promise((r) => setTimeout(r, TOGETHER));
    const notes = waiting.splice(0, 50);
    sending = null;
    waiting = [];
    await fetch(`${base}rpc/note_slips`, {
      method: "POST", signal: AbortSignal.timeout(2000), headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, "content-type": "application/json" },
      body: JSON.stringify({ p_notes: notes }),
    }).catch(() => {});
  })();
}

async function whyOf(res: Response): Promise<Why> {
  const said = await res.clone().json().catch(() => null) as { code?: string } | null;
  // 57014: the database stopped it because it took too long.
  return said?.code === "57014" || res.status === 504 ? "time" : "refused";
}

/** Fetch for the database clients: the same answer, and a note when it was slow or failed. */
export const timedFetch: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(base)) return fetch(input, init);
  const what = url.slice(base.length).replace(/^rpc\//, "").split(/[?/]/)[0], start = performance.now();
  const note = async (why: Why | null) => {
    const ms = performance.now() - start;
    if (!why && ms < SLOW) return;
    // After the page is sent. In the cache everybody shares there is no page to wait for, and nobody waits for the note.
    try { after(() => noteSlip(what, ms, why)); } catch { void noteSlip(what, ms, why); }
  };
  try {
    const res = await fetch(input, init);
    await note(res.status >= 500 ? await whyOf(res) : null);
    return res;
  } catch (e) {
    // Next stops a question itself when a page turns out not to need it; that is no error.
    const name = (e as Error)?.name;
    if (name === "TimeoutError") await note("time");
    else if (name === "TypeError") await note("away");
    throw e;
  }
};
