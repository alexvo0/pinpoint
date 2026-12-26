import { createClient } from "@/lib/supabase/client";

const MAX = 1600;

/** Shrinks a photo in the browser to at most 1600 px as WebP, which also drops its location data. */
async function shrink(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * k), height = Math.round(bmp.height * k);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  c.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/webp", 0.82));
  if (!blob) throw new Error("Could not read this photo.");
  return { blob, width, height };
}

/** Puts photos with a log of yours: files in the private log-photos bucket, under your own folder. `from`: how many it has already. */
export async function addPhotos(logId: string, files: File[], from: number): Promise<{ added: number; error: string | null }> {
  const supabase = createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (typeof uid !== "string") return { added: 0, error: "Sign in to add photos." };
  const some = files.slice(0, 10);
  let added = 0;
  for (const f of some) {
    try {
      const { blob, width, height } = await shrink(f);
      const path = `${uid}/${logId}/${crypto.randomUUID()}.webp`;
      const up = await supabase.storage.from("log-photos").upload(path, blob, { contentType: "image/webp" });
      if (up.error) throw up.error;
      const ins = await supabase.from("log_photos").insert({ log_id: Number(logId), storage_path: path, width, height, position: from + added });
      if (ins.error) { await supabase.storage.from("log-photos").remove([path]); throw ins.error; }
      added++;
    } catch { /* counted below */ }
  }
  const missed = some.length - added;
  return { added, error: missed ? `${missed === 1 ? "One photo" : `${missed} photos`} could not be added.` : null };
}
