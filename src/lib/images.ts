import type { EntityImage } from "@/lib/data";

/** A photo of our own (not a drawing): it goes behind the top of the item page. */
export const hasPhoto = (image: EntityImage | null) => !!image && image.kind === "photo" && !!image.storage_path;

/** Where a profile photo is served from. Only files in our own bucket: an address from elsewhere gives null. */
export function photoUrl(path: string | null | undefined): string | null {
  if (!path || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(path)) return null;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/${path}`;
}
