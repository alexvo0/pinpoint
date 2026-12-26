import { createClient } from "@supabase/supabase-js";

export const BUCKET = "backups";

/** The files, as far as copies need them. A name is `<bucket>/<path>`. */
export type Store = {
  upload(name: string, body: Buffer): Promise<void>;
  download(name: string): Promise<Buffer>;
  copy(from: string, to: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(names: string[]): Promise<void>;
};

const split = (name: string) => ({ bucket: name.slice(0, name.indexOf("/")), path: name.slice(name.indexOf("/") + 1) });

/** Our files at Supabase. An error never names a file, because the path of a photo holds whose it is and the log is public. */
export function supabaseStore(url: string, secretKey: string): Store {
  const { storage } = createClient(url, secretKey, { auth: { persistSession: false } });
  const done = <T,>(what: string, { data, error }: { data: T | null; error: { name: string; statusCode?: string } | null }): T => {
    if (error || data === null) throw new Error(`Could not ${what} a file: ${error?.name ?? "no answer"} ${error?.statusCode ?? ""}`);
    return data;
  };
  return {
    async upload(name, body) {
      const { bucket, path } = split(name);
      done("save", await storage.from(bucket).upload(path, body, { contentType: "application/gzip" }));
    },
    async download(name) {
      const { bucket, path } = split(name);
      return Buffer.from(await done("read", await storage.from(bucket).download(path)).arrayBuffer());
    },
    async copy(from, to) {
      const a = split(from), b = split(to);
      done("copy", await storage.from(a.bucket).copy(a.path, b.path, { destinationBucket: b.bucket }));
    },
    async move(from, to) {
      const a = split(from), b = split(to);
      done("move", await storage.from(a.bucket).move(a.path, b.path, { destinationBucket: b.bucket }));
    },
    async remove(names) {
      for (let i = 0; i < names.length; i += 100) {
        const part = names.slice(i, i + 100).map(split);
        done("remove", await storage.from(part[0].bucket).remove(part.map((p) => p.path)));
      }
    },
  };
}
