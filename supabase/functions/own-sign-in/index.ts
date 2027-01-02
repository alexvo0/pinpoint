// Gives somebody who is signed in a second sign-in of their own, for the icon on the home screen of an iPhone (src/app/auth/own/route.ts says why).
// It runs at Supabase, because making one takes the secret key and that stays away from the app. Put it there again after a change: README beside this.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const answer = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return answer(405, { error: "post" });
  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
  const secret = keys.default ?? Object.values(keys)[0] ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) return answer(500, { error: "no key" });
  if (!token) return answer(401, { error: "sign in" });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  // Asks Supabase itself, so a sign-in that was ended gets nothing. Whose it is comes from there, never from what was sent along.
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user?.email) return answer(401, { error: "sign in" });

  // Makes a code that works once. No email goes out.
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
  // An address can only be of one person, and still: never a code for somebody else.
  if (error || data.user.id !== user.id) return answer(502, { error: "no code" });
  return answer(200, { code: data.properties.hashed_token });
});
