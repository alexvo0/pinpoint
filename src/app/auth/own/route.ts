import { createClient } from "@/lib/supabase/server";

/**
 * A sign-in of its own for the icon on a home screen (Alex, 2 Jan 2027). Since iOS 17.2 an iPhone copies the cookies of Safari when somebody adds the
 * icon, so both start with the same sign-in. Supabase takes a key that was renewed by the other for a stolen one, and ends it in both places.
 * The old one is left alone: it is Safari's. Called once per icon, by AppSetup. When it doesn't work they stay signed in as they were.
 */
export async function POST() {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  // Not signed in: whoever signs in here later has one of their own already.
  if (!session) return Response.json({ own: true });
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/own-sign-in`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, authorization: `Bearer ${session.access_token}` },
  }).catch(() => null);
  const code = r?.ok ? ((await r.json().catch(() => null)) as { code?: string } | null)?.code : null;
  if (!code) return Response.json({ own: false }, { status: 502 });
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: code, type: "magiclink" });
  return Response.json({ own: !error && !!data.session }, { status: error ? 502 : 200 });
}
