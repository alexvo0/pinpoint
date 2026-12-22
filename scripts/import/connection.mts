import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ClientConfig } from "pg";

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
