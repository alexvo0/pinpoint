import type { EntityImage } from "@/lib/data";

/** A photo of our own (not a drawing): it goes behind the top of the item page. */
export const hasPhoto = (image: EntityImage | null) => !!image && image.kind === "photo" && !!image.storage_path;
