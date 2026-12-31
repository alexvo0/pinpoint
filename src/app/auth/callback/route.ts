import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-next";

/**
 * Everybody who signs in lands here. Google comes with a one-time code: swapping it for a session sets the auth cookies.
 * Who typed the code from an email is signed in already and comes without one. Then we send the person on.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  const supabase = await createClient();
  const { data: { user } } = code ? await supabase.auth.exchangeCodeForSession(code) : await supabase.auth.getUser();
  if (user) {
    // Somebody who follows nothing yet starts with choosing what to follow. If this can't be read, Home it is.
    if (next === "/") {
      const { data, error: failed } = await supabase.from("list_follows").select("list_id").eq("user_id", user.id).limit(1);
      if (!failed && !data.length) return NextResponse.redirect(new URL("/start", request.url));
    }
    return NextResponse.redirect(new URL(next, request.url));
  }

  return NextResponse.redirect(new URL("/login?error=link", request.url));
}
