import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "pg";
import sharp from "sharp";
import { SITE_URL } from "../../../src/lib/site.ts";

export type Picture = {
  /** The entity's (source, natural_key), never its name. */
  entity: { source: string; key: string };
  kind: "photo" | "outline" | "shape";
  /** Photos: files/<file>-<size>.webp for each size, or one `download` address on Wikimedia. */
  file?: string;
  download?: string;
  sizes?: number[];
  /** The point the crop keeps, as shares of width and height. */
  focus?: [number, number];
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
export type Download = (url: string) => Promise<Buffer>;
export type PictureReport = { photos: number; drawings: number; unknownEntities: string[]; photosLeftOut: string[]; /** Changed in the back-end, so left alone. */ byHand: string[]; failed: string[] };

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
      if (!(p.file || p.download) || !p.sizes?.length) problem("a photo needs a file or download, and sizes");
      if (p.download && (p.sizes?.length !== 1 || !p.download.startsWith("https://upload.wikimedia.org/")))
        problem("a download is one size from upload.wikimedia.org");
      if (!PHOTO_LICENCE.test(p.licence)) problem(`licence not allowed: ${p.licence}`);
      if (!FREE.includes(p.licence) && (!p.author || !p.licenceUrl)) problem("credit is incomplete");
      if (p.focus?.some((v) => !(v >= 0 && v <= 1))) problem("the focus is a share between 0 and 1");
    } else if (!p.svgPath || !p.svgViewbox) problem("a drawing needs a path and a viewbox");
    else if (!/^[MLCZ\d .-]+$/.test(p.svgPath)) problem("unexpected characters in the path");
  }
  return problems;
}

/** The photo at the wanted width as webp, small enough for the bucket. */
async function toWebp(original: Buffer, width: number): Promise<Buffer> {
  for (const quality of [80, 65, 50]) {
    const body = await sharp(original).rotate().resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer();
    if (body.length <= MAX_FILE_BYTES) return body;
  }
  throw new Error("too large for the bucket");
}

async function photoFiles(p: Picture, download: Download) {
  const files = p.download
    ? [{ size: p.sizes![0], body: await toWebp(await download(p.download), p.sizes![0]) }]
    : await Promise.all(p.sizes!.map(async (size) => ({ size, body: await readFile(path.join(FILES_DIR, `${p.file}-${size}.webp`)) })));
  for (const f of files) if (f.body.length > MAX_FILE_BYTES) throw new Error(`${p.file}-${f.size}.webp is larger than the bucket allows`);
  return files;
}

/**
 * Loads the pictures, one per entity, replacing the one an entity has. Without `upload` the photos are left out.
 * Files go up before the rows are kept, so a row never points at a missing file. A photo already loaded from the
 * same address is not downloaded again, so a run that stopped or lost a few can simply be repeated.
 */
export async function loadPictures(
  db: Client, pictures: Picture[], options: { apply: boolean; upload?: Upload; download?: Download },
): Promise<PictureReport> {
  const report: PictureReport = { photos: 0, drawings: 0, unknownEntities: [], photosLeftOut: [], byHand: [], failed: [] };
  const { rows } = await db.query<{ id: string; source: string; natural_key: string; source_url: string | null; sizes: number[] | null; by_hand: boolean }>(
    // The column by_hand is not there yet in a trial against a database without its migration.
    `select e.id, e.source, e.natural_key, i.source_url, i.sizes, coalesce((to_jsonb(i) ->> 'by_hand')::boolean, false)
       or exists (select 1 from public.catalogue_edits h where h.entity_id = e.id and h.action = 'edit_photo' and h.undone_at is null) as by_hand from public.entities e
     join unnest($1::text[], $2::text[]) k(source, key) on k.source = e.source and k.key = e.natural_key
     left join public.entity_images i on i.entity_id = e.id`,
    [pictures.map((p) => p.entity.source), pictures.map((p) => p.entity.key)],
  );
  const found = new Map(rows.map((r) => [`${r.source} ${r.natural_key}`, r]));

  const ready: { id: string; p: Picture }[] = [];
  for (const p of pictures) {
    const entity = found.get(label(p));
    if (!entity) {
      report.unknownEntities.push(label(p));
      continue;
    }
    if (entity.by_hand) {
      report.byHand.push(label(p));
      continue;
    }
    if (p.kind === "photo") {
      const loaded = !!p.download && entity.source_url === p.sourceUrl && String(entity.sizes) === String(p.sizes);
      if (options.apply && !options.upload) {
        report.photosLeftOut.push(label(p));
        continue;
      }
      // A dry run downloads nothing.
      if (options.apply && !loaded) {
        try {
          for (const { size, body } of await photoFiles(p, options.download ?? wikimediaDownload))
            await options.upload!(`${entity.id}/${size}.webp`, body);
        } catch (error) {
          report.failed.push(`${label(p)}: ${(error as Error).message}`);
          continue;
        }
      } else if (!p.download) await photoFiles(p, wikimediaDownload);
      report.photos++;
    } else report.drawings++;
    ready.push({ id: entity.id, p });
  }

  // A part at a time and only what differs, because the app uses the same small machine.
  if (!options.apply) await db.query("begin");
  try {
    for (let at = 0; at < ready.length; at += AT_ONCE) {
      const from = performance.now();
      await db.query(
        `insert into public.entity_images
           (entity_id, kind, storage_path, sizes, svg_path, svg_viewbox, source, source_url, title, author,
            licence, licence_url, changes, focus_x, focus_y, checked_at)
         select x.*, now() from jsonb_to_recordset($1::jsonb) as x(
           entity_id bigint, kind text, storage_path text, sizes int[], svg_path text, svg_viewbox text, source text, source_url text,
           title text, author text, licence text, licence_url text, changes text, focus_x float8, focus_y float8)
         on conflict (entity_id) do update set
           kind = excluded.kind, storage_path = excluded.storage_path, sizes = excluded.sizes,
           svg_path = excluded.svg_path, svg_viewbox = excluded.svg_viewbox, source = excluded.source,
           source_url = excluded.source_url, title = excluded.title, author = excluded.author,
           licence = excluded.licence, licence_url = excluded.licence_url, changes = excluded.changes,
           focus_x = excluded.focus_x, focus_y = excluded.focus_y, checked_at = excluded.checked_at
         where to_jsonb(entity_images) - array['id', 'created_at', 'checked_at'] is distinct from to_jsonb(excluded) - array['id', 'created_at', 'checked_at']`,
        [JSON.stringify(ready.slice(at, at + AT_ONCE).map(({ id, p }) => ({
          entity_id: id, kind: p.kind, storage_path: p.kind === "photo" ? id : null, sizes: p.sizes ?? [], svg_path: p.svgPath,
          svg_viewbox: p.svgViewbox, source: p.source, source_url: p.sourceUrl, title: p.title, author: p.author, licence: p.licence,
          licence_url: p.licenceUrl, changes: p.changes, focus_x: p.focus?.[0] ?? 0.5, focus_y: p.focus?.[1] ?? 0.5,
        })))],
      );
      if (options.apply) await sleep(performance.now() - from);
    }
    return report;
  } finally {
    if (!options.apply) await db.query("rollback");
  }
}

const PAUSE_MS = 1500;
/** Pictures per step of a load. */
const AT_ONCE = 100;

/** One file at a time from Wikimedia, waiting as long as it asks. */
export const wikimediaDownload: Download = async (url) => {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": `PhotoImport/1.0 (+${SITE_URL})` }, signal: AbortSignal.timeout(60_000) });
    if ((res.status === 429 || res.status === 503) && attempt < 4) {
      await sleep((Number(res.headers.get("retry-after")) || 15) * 1000 + 1000);
      continue;
    }
    if (!res.ok) throw new Error(`Wikimedia answered ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    await sleep(PAUSE_MS);
    return body;
  }
};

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

export type Remove = (storagePaths: string[]) => Promise<void>;
const MOST_AT_ONCE = 25;

/**
 * Files of a photo in a size that it no longer has, such as the small ones of the first test. A file without a photo
 * row is not touched. More than a few means that something else is wrong, so then nothing goes.
 */
export async function removeOldSizes(db: Client, remove?: Remove): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `select o.name from storage.objects o
     join public.entity_images i on i.storage_path = split_part(o.name, '/', 1)
     where o.bucket_id = 'entity-images' and o.name ~ '^[0-9]+/[0-9]+[.]webp$' and cardinality(i.sizes) > 0
       and split_part(split_part(o.name, '/', 2), '.', 1)::int <> all (i.sizes)
     order by o.name`,
  );
  const names = rows.map((r) => r.name);
  if (names.length > MOST_AT_ONCE) throw new Error(`${names.length} files look unused, more than ${MOST_AT_ONCE}: nothing removed`);
  if (remove && names.length > 0) await remove(names);
  return names;
}

/** Takes files out of the public bucket. */
export function storageRemove(projectUrl: string, secretKey: string): Remove {
  return async (prefixes) => {
    const res = await fetch(`${projectUrl.replace(/\/$/, "")}/storage/v1/object/entity-images`, {
      method: "DELETE",
      headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Storage answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
}
