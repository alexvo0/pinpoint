import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-next";

/**
 * Google sign-in and email links both land here with a one-time code.
 * Swapping it for a session sets the auth cookies, then we send the person on.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { data: signed, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Somebody who follows nothing yet starts with choosing what to follow. If this can't be read, Home it is.
      if (next === "/") {
        const { data, error: failed } = await supabase.from("list_follows").select("list_id").eq("user_id", signed.user.id).limit(1);
        if (!failed && !data.length) return NextResponse.redirect(new URL("/start", request.url));
      }
      return NextResponse.redirect(new URL(next, request.url));
    }
  }

  return NextResponse.redirect(new URL("/login?error=link", request.url));
}
