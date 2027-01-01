import "server-only";
import { createClient } from "@supabase/supabase-js";
import { timedFetch } from "@/lib/health";
import { withShelves } from "@/lib/shelf";

/** Supabase as somebody who is not signed in: only for what is the same for everybody, so it can be cached. */
export function publicClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: withShelves((url, init) => timedFetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(8000) })) },
  });
}
