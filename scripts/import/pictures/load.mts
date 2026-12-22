import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Client } from "pg";

export type Picture = {
  /** The entity's (source, natural_key), never its name. */
  entity: { source: string; key: string };
  kind: "photo" | "outline" | "shape";
  /** Photos: files/<file>-<size>.webp for each size. */
  file?: string;
  sizes?: number[];
  svgPath?: string;
  svgViewbox?: string;
  source: string;
  sourceUrl: string;
  title?: string;
  author?: string;
  licence: string;
  licenceUrl?: string;
  changes?: string;
};

export type Upload = (storagePath: string, body: Buffer) => Promise<void>;
export type PictureReport = { photos: number; drawings: number; unknownEntities: string[]; photosLeftOut: string[] };

const FILES_DIR = path.join(import.meta.dirname, "files");
const MAX_FILE_BYTES = 1_048_576;
const FREE = ["CC0", "Public domain"];
const PHOTO_LICENCE = /^(CC0|Public domain|CC BY(-SA)? \d\.\d( [a-z]{2,3})?)$/;

export const label = (p: Picture) => `${p.entity.source} ${p.entity.key}`;

/** What has to be right before anything is loaded. */
export function pictureProblems(pictures: Picture[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const p of pictures) {
    const problem = (text: string) => problems.push(`${label(p)}: ${text}`);
    if (seen.has(label(p))) problem("more than one picture");
    seen.add(label(p));
    for (const url of [p.sourceUrl, p.licenceUrl]) if (url && !url.startsWith("https://")) problem(`not an https address: ${url}`);
    if (p.kind === "photo") {
      if (!p.file || !p.sizes?.length) problem("a photo needs a file and sizes");
      if (!PHOTO_LICENCE.test(p.licence)) problem(`licence not allowed: ${p.licence}`);
      if (!FREE.includes(p.licence) && (!p.author || !p.licenceUrl)) problem("credit is incomplete");
    } else if (!p.svgPath || !p.svgViewbox) problem("a drawing needs a path and a viewbox");
    else if (!/^[MLCZ\d .-]+$/.test(p.svgPath)) problem("unexpected characters in the path");
  }
  return problems;
}

/**
 * Loads the pictures, one per entity, replacing the one an entity has. Without `upload` the photos are left out.
 * Files go up before the rows are kept, so a row never points at a missing file.
 */
export async function loadPictures(
  db: Client, pictures: Picture[], options: { apply: boolean; upload?: Upload },
): Promise<PictureReport> {
  const report: PictureReport = { photos: 0, drawings: 0, unknownEntities: [], photosLeftOut: [] };
  await db.query("begin");
  try {
    const { rows } = await db.query<{ id: string; source: string; natural_key: string }>(
      `select e.id, e.source, e.natural_key from public.entities e
       join unnest($1::text[], $2::text[]) k(source, key) on k.source = e.source and k.key = e.natural_key`,
      [pictures.map((p) => p.entity.source), pictures.map((p) => p.entity.key)],
    );
    const ids = new Map(rows.map((r) => [`${r.source} ${r.natural_key}`, r.id]));
    for (const p of pictures) {
      const id = ids.get(label(p));
      if (!id) {
        report.unknownEntities.push(label(p));
        continue;
      }
      if (p.kind === "photo") {
        const files = await Promise.all(p.sizes!.map(async (size) => {
          const body = await readFile(path.join(FILES_DIR, `${p.file}-${size}.webp`));
          if (body.length > MAX_FILE_BYTES) throw new Error(`${p.file}-${size}.webp is larger than the bucket allows`);
          return { size, body };
        }));
        if (options.apply && !options.upload) {
          report.photosLeftOut.push(label(p));
          continue;
        }
        if (options.apply) for (const { size, body } of files) await options.upload!(`${id}/${size}.webp`, body);
        report.photos++;
      } else report.drawings++;
      await db.query(
        `insert into public.entity_images
           (entity_id, kind, storage_path, sizes, svg_path, svg_viewbox, source, source_url, title, author,
            licence, licence_url, changes, checked_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
         on conflict (entity_id) do update set
           kind = excluded.kind, storage_path = excluded.storage_path, sizes = excluded.sizes,
           svg_path = excluded.svg_path, svg_viewbox = excluded.svg_viewbox, source = excluded.source,
           source_url = excluded.source_url, title = excluded.title, author = excluded.author,
           licence = excluded.licence, licence_url = excluded.licence_url, changes = excluded.changes,
           checked_at = excluded.checked_at`,
        [id, p.kind, p.kind === "photo" ? id : null, p.sizes ?? [], p.svgPath ?? null, p.svgViewbox ?? null, p.source,
          p.sourceUrl, p.title ?? null, p.author ?? null, p.licence, p.licenceUrl ?? null, p.changes ?? null],
      );
    }
    await db.query(options.apply ? "commit" : "rollback");
    return report;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

/** Puts files in the public bucket, replacing a file of the same name. */
export function storageUpload(projectUrl: string, secretKey: string): Upload {
  return async (storagePath, body) => {
    const res = await fetch(`${projectUrl.replace(/\/$/, "")}/storage/v1/object/entity-images/${storagePath}`, {
      method: "POST",
      headers: {
        apikey: secretKey, Authorization: `Bearer ${secretKey}`, "Content-Type": "image/webp",
        "Cache-Control": "max-age=31536000", "x-upsert": "true",
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Storage answered ${res.status} for ${storagePath}: ${(await res.text()).slice(0, 200)}`);
  };
}
