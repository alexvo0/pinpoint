import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { BEEN } from "@/lib/been";

/** Refreshes the Supabase auth session cookie on every request. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not put code between createServerClient and getClaims: it keeps the session valid.
  const { data } = await supabase.auth.getClaims();
  if (data?.claims) {
    // Says only that somebody signed in here before, never who: next time this browser opens on "Welcome back" (Alex, 30 Dec 2026).
    if (!request.cookies.has(BEEN)) response.cookies.set(BEEN, "1", { path: "/", maxAge: 31_536_000, httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:" });
  } else if (request.nextUrl.pathname === "/" && !request.cookies.getAll().some((c) => /^sb-.+-auth-token/.test(c.name) && c.value)) {
    // Home is empty without an account, so somebody new starts with choosing at once. With a session that can't be read just now Home it stays.
    return NextResponse.redirect(new URL(request.cookies.has(BEEN) ? "/login" : "/start", request.url));
  }
  return response;
}
