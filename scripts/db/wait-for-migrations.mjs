// Runs before `next build` on Vercel. A production build waits until the live database has every migration in
// supabase/migrations (applied by .github/workflows/migrate.yml on the same merge), so new code never goes live
// before the database change it needs. If they are not all there after 8 minutes the build fails, and the
// previous version of the app stays live. Preview builds and local builds don't wait.
import { readdirSync } from "node:fs";

if (process.env.VERCEL_ENV !== "production") process.exit(0);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error("wait-for-migrations: Supabase address or key missing");
  process.exit(1);
}

const names = readdirSync(new URL("../../supabase/migrations/", import.meta.url))
  .filter((f) => f.endsWith(".sql"))
  .map((f) => f.replace(/^\d+_/, "").replace(/\.sql$/, ""));

const deadline = Date.now() + 8 * 60_000;
for (;;) {
  let pending;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/pending_migrations`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ names }),
    });
    // Before pending_migrations itself exists the call fails: that also means "not yet".
    pending = res.ok ? await res.json() : [`(database answered ${res.status})`];
  } catch (e) {
    pending = [`(${e.message})`];
  }
  if (pending.length === 0) {
    console.log(`wait-for-migrations: database has all ${names.length} migrations`);
    process.exit(0);
  }
  if (Date.now() > deadline) {
    console.error(`wait-for-migrations: still missing after 8 minutes: ${pending.join(", ")}`);
    console.error("Check the 'Database migrations' run on GitHub. The previous deployment stays live.");
    process.exit(1);
  }
  console.log(`wait-for-migrations: waiting for ${pending.join(", ")}`);
  await new Promise((r) => setTimeout(r, 10_000));
}
