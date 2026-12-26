import { createClient } from "@supabase/supabase-js";
import { cellPath, INDEX_FILE, type PlaceIndex } from "../../src/lib/place-files.ts";

/** The public bucket "places", as far as a load needs it. */
export type Bucket = {
  /** Null when it isn't there. */
  get(path: string): Promise<Buffer | null>;
  put(path: string, body: Buffer, keep: number): Promise<void>;
  /** Makes the bucket when the migration that does it hasn't run yet: both start at a merge. */
  ready(): Promise<void>;
  list(folder: string): Promise<string[]>;
  remove(paths: string[]): Promise<void>;
};

export function bucket(url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY): Bucket {
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are both needed.");
  const { storage } = createClient(url, key, { auth: { persistSession: false } }), places = storage.from("places");
  const check = (what: string, error: { message: string } | null) => { if (error) throw new Error(`Could not ${what}: ${error.message}`); };
  return {
    async ready() {
      if ((await storage.getBucket("places")).error) check("make the bucket", (await storage.createBucket("places", { public: true })).error);
    },
    async get(path) {
      const { data, error } = await places.download(path);
      if (error && !["400", "404"].includes(String((error as { statusCode?: string }).statusCode ?? (error as { status?: number }).status))) check(`read ${path}`, error);
      return data && Buffer.from(await data.arrayBuffer());
    },
    async put(path, body, keep) {
      const { error } = await places.upload(path, body, { contentType: path.endsWith(".gz") ? "application/gzip" : "application/json", cacheControl: String(keep), upsert: true });
      check(`save ${path}`, error);
    },
    async list(folder) {
      const names: string[] = [];
      for (;;) {
        const { data, error } = await places.list(folder, { limit: 1000, offset: names.length, sortBy: { column: "name", order: "asc" } });
        check(`list ${folder}`, error);
        names.push(...data!.map((f) => f.name));
        if (data!.length < 1000) return names;
      }
    },
    async remove(paths) {
      for (let i = 0; i < paths.length; i += 500) check("remove old files", (await places.remove(paths.slice(i, i + 500))).error);
    },
  };
}

/**
 * Puts a load in place: first its files, then the index, so nobody finds an index whose files aren't there. The load
 * before stays for whoever still has the old index; anything older goes.
 */
export async function putPlaces(to: Bucket, index: PlaceIndex, read: (path: string) => Promise<Buffer>): Promise<string> {
  await to.ready();
  const old = await to.get(INDEX_FILE), before = old && JSON.parse(old.toString()) as PlaceIndex;
  if (before?.release === index.release) return "Nothing changed.";
  // Half of them gone is a fault at the source or in ours, never news.
  if (before && index.places < before.places * 0.7 && process.env.FEWER !== "yes") throw new Error(`Only ${index.places} places instead of ${before.places}. Set FEWER=yes when that is meant.`);
  const paths = Object.keys(index.files).map((cell) => cellPath(index.release, cell));
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < paths.length) { const p = paths[next++]; await to.put(p, await read(p), 31_536_000); } }));
  await to.put(INDEX_FILE, await read(INDEX_FILE), 300);
  const stay = new Set([INDEX_FILE, index.release, before?.release]);
  let gone = 0;
  for (const folder of (await to.list("")).filter((f) => !stay.has(f))) {
    const files = await to.list(folder);
    await to.remove(files.map((f) => `${folder}/${f}`));
    gone += files.length;
  }
  return `${paths.length} files saved${gone ? `, ${gone} old ones removed` : ""}.`;
}
