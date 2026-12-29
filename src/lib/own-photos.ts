import { createClient } from "@/lib/supabase/client";
import { addListPhoto } from "@/app/own-list-actions";
import { smallOf } from "@/lib/own-lists";
import type { Way } from "@/lib/ways";

const MAX = 1600;
/** On a list others look at: large enough for a guide on a computer, and small enough for a phone on the road. */
const LIST_MAX = 1200, SMALL = 224;

type Kind = "image/webp" | "image/jpeg";
/** Shrinks a photo in the browser to at most so many pixels as WebP, which also drops its location data. A browser that can't make WebP gives a PNG. */
async function shrink(file: Blob, max = MAX, kind: Kind = "image/webp", quality = 0.82): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * k), height = Math.round(bmp.height * k);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  c.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, kind, quality));
  if (!blob) throw new Error("Could not read this photo.");
  return { blob, width, height };
}

/** The number of a log, or something spotted, which is no log. */
export type PhotosTo = string | { entity: string; way: Way };

/** Puts photos with a log of yours, or with something spotted: files in the private log-photos bucket, under your own folder. `from`: how many it has already. */
export async function addPhotos(to: PhotosTo, files: File[], from: number): Promise<{ added: number; error: string | null }> {
  const supabase = createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (typeof uid !== "string") return { added: 0, error: "Sign in to add photos." };
  const some = files.slice(0, 10);
  let row: Record<string, unknown>, folder: string;
  if (typeof to === "string") { row = { log_id: Number(to) }; folder = to; }
  else {
    // The tick can stand at another number, when two things of ours turned out to be one.
    const { data } = await supabase.rpc("my_way_tick", { p_entity: Number(to.entity), p_way: to.way });
    if (!data) return { added: 0, error: "The photos could not be added." };
    row = { entity_id: Number(data.thing), way: to.way, user_id: uid }; folder = `${to.way}-${data.thing}`;
  }
  const table = typeof to === "string" ? "log_photos" : "way_photos";
  let added = 0;
  for (const f of some) {
    try {
      const { blob, width, height } = await shrink(f);
      const path = `${uid}/${folder}/${crypto.randomUUID()}.webp`;
      const up = await supabase.storage.from("log-photos").upload(path, blob, { contentType: "image/webp" });
      if (up.error) throw up.error;
      const ins = await supabase.from(table).insert({ ...row, storage_path: path, width, height, position: from + added });
      if (ins.error) { await supabase.storage.from("log-photos").remove([path]); throw ins.error; }
      added++;
    } catch { /* counted below */ }
  }
  const missed = some.length - added;
  return { added, error: missed ? `${missed === 1 ? "One photo" : `${missed} photos`} could not be added.` : null };
}

/**
 * Shows a photo with one thing on a list of yours, for everybody who sees that list. The file gets a name nobody can guess, and
 * a small copy for in a row. Gives what went wrong, or null.
 */
export async function addPhotoToList(listId: string, entity: string, file: Blob): Promise<string | null> {
  const supabase = createClient(), bucket = supabase.storage.from("list-photos");
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (typeof uid !== "string") return "Sign in to add photos.";
  let paths: string[] = [];
  try {
    const [{ blob, width, height }, small] = await Promise.all([shrink(file, LIST_MAX), shrink(file, SMALL)]);
    // A browser that can't make WebP gives a PNG.
    const ext = blob.type === "image/webp" ? "webp" : "png", path = `${uid}/${listId}/${crypto.randomUUID()}.${ext}`;
    paths = [path, smallOf(path)];
    const up = await Promise.all([blob, small.blob].map((b, i) => bucket.upload(paths[i], b, { contentType: b.type, cacheControl: "31536000" })));
    if (up.some((u) => u.error)) throw new Error("upload");
    const r = await addListPhoto(listId, entity, path, width, height);
    if (r.ok) return null;
    await bucket.remove(paths);
    return r.error;
  } catch {
    if (paths.length) await bucket.remove(paths).catch(() => {});
    return "That photo could not be added.";
  }
}

/** Uploads a photo of a thing from the back-end, under a name of its own, so the old one is still there for undo. Null when it didn't work. */
export async function uploadThingPhoto(id: string, file: Blob): Promise<{ path: string; size: number; format: "webp" | "jpg" } | null> {
  const MOST = 1_048_576;
  try {
    let shot = await shrink(file, 1280);
    // An iPhone can't make WebP.
    const kind: Kind = shot.blob.type === "image/webp" ? "image/webp" : "image/jpeg";
    for (const quality of [0.82, 0.65, 0.5]) {
      if (shot.blob.type === kind && shot.blob.size <= MOST) break;
      shot = await shrink(file, 1280, kind, quality);
    }
    const format = kind === "image/webp" ? "webp" : "jpg", path = `${id}/${crypto.randomUUID()}`;
    const { error } = await createClient().storage.from("entity-images").upload(`${path}/${shot.width}.${format}`, shot.blob, { contentType: kind, cacheControl: "31536000" });
    return error ? null : { path, size: shot.width, format };
  } catch {
    return null;
  }
}
