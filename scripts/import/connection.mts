import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Client, ClientConfig } from "pg";

/** Where to load into, from DATABASE_URL. */
export async function connection(): Promise<ClientConfig> {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the database to load into");
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL.trim());
  } catch {
    // The original error would print the address with its password.
    throw new Error("DATABASE_URL is not a valid address. Special characters in the password have to be percent-encoded");
  }
  if (["localhost", "127.0.0.1"].includes(url.hostname)) return { connectionString: url.href };
  // These would override the setting below.
  for (const option of ["sslmode", "sslrootcert"]) url.searchParams.delete(option);
  const ca = await readFile(path.join(import.meta.dirname, "supabase-ca.crt"), "utf8");
  return { connectionString: url.href, ssl: { ca, rejectUnauthorized: true } };
}

/** Waits until the database has every migration of this commit: "Database migrations" runs beside a load on main. */
export async function allMigrations(db: Client): Promise<void> {
  const files = (await readdir(path.join(import.meta.dirname, "../../supabase/migrations"))).filter((file) => file.endsWith(".sql"));
  const names = files.map((file) => file.replace(/^\d+_/, "").replace(/\.sql$/, ""));
  const deadline = Date.now() + 8 * 60_000;
  for (;;) {
    const { rows } = await db.query<{ name: string }>(
      "select n as name from unnest($1::text[]) n where n not in (select name from supabase_migrations.schema_migrations where name is not null)", [names]);
    if (rows.length === 0) return;
    if (Date.now() > deadline) throw new Error(`Not applied: ${rows.map((r) => r.name).join(", ")}`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
}
