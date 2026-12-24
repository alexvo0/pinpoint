import "server-only";
import { headers } from "next/headers";

/** What day it is where somebody is, as YYYY-MM-DD. Vercel says which time zone a connection comes from; without it: UTC. */
export async function todayHere(): Promise<string> {
  const zone = (await headers()).get("x-vercel-ip-timezone") ?? "UTC";
  // en-CA writes a date as YYYY-MM-DD.
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}
