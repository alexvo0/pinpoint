import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { setCategories } from "@/lib/categories";
import { getCategoryRows } from "@/lib/category-rows";
import { timedFetch } from "@/lib/health";
import { withShelves } from "@/lib/shelf";

/**
 * Supabase client for Server Components, Route Handlers and Server Actions.
 * Acts as the signed-in person, so row level security applies.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // The client reads the clock for the session, so it waits for a real request and never runs while prerendering.
  await io();
  // Everything that draws a category reads data first, so its names are in place by then.
  setCategories(await getCategoryRows());
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      global: { fetch: withShelves(timedFetch) },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component: the proxy refreshes the session instead.
          }
        },
      },
    },
  );
}
