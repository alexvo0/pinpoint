import "server-only";
import { headers } from "next/headers";

// How often one connection asked in the last minute. Only in the memory of this server and gone after that minute:
// enough to stop a script that wants everything, and nothing is kept about anybody.
const seen = new Map<string, { n: number; until: number }>();

/** False once this connection asked more than `most` times in a minute. */
export async function mayAsk(what: string, most: number): Promise<boolean> {
  const from = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "", now = Date.now(), key = `${what} ${from}`;
  if (seen.size > 5000) for (const [k, v] of seen) if (v.until < now) seen.delete(k);
  const have = seen.get(key);
  if (!have || have.until < now) { seen.set(key, { n: 1, until: now + 60_000 }); return true; }
  return ++have.n <= most;
}
