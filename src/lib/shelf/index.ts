import "server-only";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { noteSlip, timedFetch } from "@/lib/health";
import { shelves } from "./ask.ts";

const FILES = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/shelves`;
const unzip = promisify(gunzip);

/** A file never changes under its name, so the cache all servers share may keep it. */
async function open<T>(path: string): Promise<T> {
  const start = performance.now(), res = await fetch(`${FILES}/${path}`, { next: { revalidate: 30 * 86_400 }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) { void noteSlip("shelf_files", performance.now() - start, "refused"); throw new Error(`shelves: ${res.status} for ${path}`); }
  return JSON.parse((await unzip(Buffer.from(await res.arrayBuffer()))).toString()) as T;
}

const all = shelves({ base: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, files: open,
  // An older answer does no harm: every question about such a list says anew how things stand. Without it a new server would first wait for the database.
  asked: { next: { revalidate: 60 } }, failed: (e) => console.error(e) });
/** Fetch for the database clients, that knows the lists whose things stand mostly in files. */
export const withShelves = all.between;
/** Which lists those are: the browser asks about them by way of our server. */
export const filedLists = () => all.lists(timedFetch);
