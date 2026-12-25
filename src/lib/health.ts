import "server-only";
import { after } from "next/server";

/** From here on an answer counts as slow. note_slip() leaves out anything quicker. */
const SLOW = 1000;
type Why = "time" | "refused" | "away" | "broke";
const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`;

/** Writes down that an answer was slow or failed: which part of the app, never whose or what was asked. */
export async function noteSlip(what: string, ms: number, why: Why | null = null): Promise<void> {
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  await fetch(`${base}rpc/note_slip`, {
    method: "POST", signal: AbortSignal.timeout(2000), headers: { apikey: key, "content-type": "application/json" },
    body: JSON.stringify({ p_what: what, p_ms: Math.round(ms), p_why: why }),
  }).catch(() => {});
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
    // After the page is sent. In the cache everybody shares there is no page to wait for, so it goes along right away.
    try { after(() => noteSlip(what, ms, why)); } catch { await noteSlip(what, ms, why); }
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
