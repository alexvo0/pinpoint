import type { Client } from "pg";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import { createGunzip, gzipSync } from "node:zlib";
import { readCopy, type Copy } from "./bring-back.mts";
import { writeCopy } from "./copy.mts";
import { BUCKET, type Store } from "./store.mts";

export const KEEP_DAYS = 30;
/** People's own photos, and those of things that were uploaded in the back-end. Other pictures of things come from the repository. */
const PHOTOS = ["log-photos", "list-photos", "avatars", "entity-images"];
const uploaded = (bucket: string, path: string) => bucket !== "entity-images" || path.split("/").length === 3;

export type Night = { rows: number; photosCopied: number; photosGone: number; removed: number; megabytes: number };

/** All files in a bucket, by path. Read from the database, which knows them all at once. */
async function files(db: Client, bucket: string, folder = ""): Promise<string[]> {
  const { rows } = await db.query("select name from storage.objects where bucket_id = $1 and starts_with(name, $2) order by name", [bucket, folder]);
  return rows.map((r) => r.name);
}

/**
 * One night: `rows/<moment>.gz` with every row, and in `photos/` one copy of each photo. A photo that somebody removed
 * moves to `gone/<day>/`. What is thirty days old goes, so nothing outlives its deletion by more than 31 days, but only after tonight's copy is saved and read back.
 */
export async function nightly(db: Client, store: Store, now = new Date()): Promise<Night> {
  const lines: string[] = [];
  await writeCopy(db, (line) => { lines.push(line); });
  const name = `rows/${now.toISOString().slice(0, 19).replaceAll(":", "-")}.gz`;
  await store.upload(`${BUCKET}/${name}`, gzipSync(lines.join("\n") + "\n"));
  const saved = await openCopy(store, name);

  const day = now.toISOString().slice(0, 10);
  const night: Night = { rows: [...saved.rows.values()].reduce((n, r) => n + r.length, 0), photosCopied: 0, photosGone: 0, removed: 0, megabytes: 0 };
  for (const bucket of PHOTOS) {
    const live = new Set((await files(db, bucket)).filter((f) => uploaded(bucket, f)));
    const folder = `photos/${bucket}/`;
    const copied = new Set((await files(db, BUCKET, folder)).map((f) => f.slice(folder.length)));
    for (const path of live) if (!copied.has(path)) {
      await store.copy(`${bucket}/${path}`, `${BUCKET}/${folder}${path}`);
      night.photosCopied++;
    }
    for (const path of copied) if (!live.has(path)) {
      await store.move(`${BUCKET}/${folder}${path}`, `${BUCKET}/gone/${day}/${bucket}/${path}`);
      night.photosGone++;
    }
  }

  // A list that was merged into another a month ago can't come back any more: its photos go, once each has its copy elsewhere.
  const { rows: gone } = await db.query(`select path from (select distinct p ->> 'storage_path' as path, m.photos from public.list_merges m, jsonb_array_elements(m.saved -> 'rows' -> 'list_photos') p
      where m.merged_at < $1::timestamptz - interval '${KEEP_DAYS} days') x
    where not exists (select 1 from public.list_photos l where l.storage_path = x.path) and not exists (select 1 from jsonb_array_elements(x.photos) c where c ->> 'path' = x.path and c ->> 'to' is null)`, [now]);
  if (gone.length) await store.remove(gone.flatMap(({ path }) => [path, path.replace(/\/([0-9a-f-]{36})\./, "/small-$1.")]).map((f) => `list-photos/${f}`));
  await db.query(`update public.list_merges set saved = null where saved is not null and merged_at < $1::timestamptz - interval '${KEEP_DAYS} days'`, [now]);

  // The same for ticks taken off a whole list ("Remove all my logs"), unless a photo came back. Only files in somebody's own folder.
  const { rows: off } = await db.query(`select distinct p ->> 'storage_path' as path from public.removed_ticks t, jsonb_array_elements((t.saved -> 'photos') || (t.saved -> 'way_photos')) p
    where t.removed_at < $1::timestamptz - interval '${KEEP_DAYS} days' and split_part(p ->> 'storage_path', '/', 1) = t.user_id::text
      and not exists (select 1 from public.log_photos l where l.storage_path = p ->> 'storage_path') and not exists (select 1 from public.way_photos l where l.storage_path = p ->> 'storage_path')
      and exists (select 1 from storage.objects o where o.bucket_id = 'log-photos' and o.name = p ->> 'storage_path')`, [now]);
  if (off.length) await store.remove(off.map(({ path }) => `log-photos/${path}`));
  await db.query(`delete from public.removed_ticks where removed_at < $1::timestamptz - interval '${KEEP_DAYS} days'`, [now]);
  // What somebody took off one list that changes with the years goes after the same time (list_had).
  await db.query(`delete from public.list_had where at < $1::timestamptz - interval '${KEEP_DAYS} days'`, [now]);

  const oldest = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const old = [...await files(db, BUCKET, "rows/"), ...await files(db, BUCKET, "gone/")].filter((f) => f.split("/")[1].slice(0, 10) <= oldest);
  if (old.length) await store.remove(old.map((f) => `${BUCKET}/${f}`));
  night.removed = old.length;
  const { rows: [{ bytes }] } = await db.query("select coalesce(sum((metadata->>'size')::bigint), 0) as bytes from storage.objects");
  night.megabytes = Math.round(Number(bytes) / 1_000_000);
  return night;
}

/** Whether there is a copy from the last twelve hours. */
export async function copiedLately(db: Client, now = new Date()): Promise<boolean> {
  const newest = (await files(db, BUCKET, "rows/")).at(-1);
  const since = new Date(now.getTime() - 12 * 3_600_000).toISOString().slice(0, 19).replaceAll(":", "-");
  return newest !== undefined && newest > `rows/${since}`;
}

/** The newest copy, or the newest of one day (2026-12-25). */
export async function findCopy(db: Client, day = ""): Promise<string> {
  const found = (await files(db, BUCKET, `rows/${day}`)).at(-1);
  if (!found) throw new Error(day ? "There is no copy of that day" : "There is no copy yet");
  return found;
}

export async function openCopy(store: Store, name: string): Promise<Copy> {
  const zipped = await store.download(`${BUCKET}/${name}`);
  return readCopy(createInterface({ input: Readable.from([zipped]).pipe(createGunzip()), crlfDelay: Infinity }));
}

/** Puts back the files of photos that the database names and that are gone. Returns how many, and how many have no copy either. */
export async function bringPhotosBack(db: Client, store: Store, apply: boolean): Promise<{ back: number; lost: number }> {
  const { rows } = await db.query(`select bucket, path from (
      select 'log-photos' as bucket, storage_path as path from public.log_photos
      union select 'log-photos', storage_path from public.way_photos
      union select 'list-photos', storage_path from public.list_photos
      union select 'list-photos', regexp_replace(storage_path, '/([0-9a-f-]{36})\\.', '/small-\\1.') from public.list_photos
      union select 'entity-images', storage_path || '/' || sizes[1] || '.' || format from public.entity_images where by_hand and storage_path like '%/%'
      union select 'avatars', avatar_url from public.profiles where avatar_url is not null and avatar_url not like '%://%') p
    where not exists (select 1 from storage.objects o where o.bucket_id = p.bucket and o.name = p.path)`);
  if (!rows.length) return { back: 0, lost: 0 };
  const copies = [...await files(db, BUCKET, "gone/"), ...await files(db, BUCKET, "photos/")];
  let back = 0;
  for (const { bucket, path } of rows) {
    const copy = copies.findLast((f) => f.endsWith(`/${bucket}/${path}`));
    if (!copy) continue;
    if (apply) await store.copy(`${BUCKET}/${copy}`, `${bucket}/${path}`);
    back++;
  }
  return { back, lost: rows.length - back };
}
