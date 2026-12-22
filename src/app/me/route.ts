import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Profile tab: your own page, or sign in first. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.redirect(new URL("/login?next=/me", request.url));
  const { data: p } = await supabase.from("profiles").select("username").eq("id", data.user.id).maybeSingle();
  return NextResponse.redirect(new URL(p?.username ? `/u/${p.username}` : "/", request.url));
}
