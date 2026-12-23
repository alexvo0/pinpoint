/** Looks on Wikimedia Commons for theatre banner photos of the musicals that have none, for review only. */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { SITE_URL } from "../../../src/lib/site.ts";

const DIR = path.join(import.meta.dirname, "review");
const HEADERS = { "User-Agent": `PhotoImport/1.0 (+${SITE_URL})` };
const LICENCE = /^(CC0|Public domain|CC BY(-SA)? \d\.\d( [a-z]{2,3})?)$/;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const deadline = Date.now() + 14 * 60_000;

async function get(url: string): Promise<Response> {
  for (;;) {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(40_000) });
    if ((res.status === 429 || res.status === 503) && Date.now() < deadline) {
      await sleep((Number(res.headers.get("retry-after")) || 15) * 1000 + 1000);
      continue;
    }
    await sleep(1500);
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    return res;
  }
}

type Page = { title: string; index: number; imageinfo?: { thumburl: string; descriptionurl: string; width: number; height: number; extmetadata: Record<string, { value: string }> }[] };
const missing = JSON.parse(await readFile(path.join(DIR, "musicals-missing.json"), "utf8")) as { key: string; name: string; venues: string[] }[];
const found: Record<string, unknown>[] = [];
let n = 0;
for (const m of missing) {
  const seen = new Set<string>();
  const clean = (t: string) => t.replace(/["!]/g, "");
  for (const words of [...m.venues.map((v) => `"${clean(v)}" "${clean(m.name)}"`), `"${clean(m.name)}" musical theatre sign`]) {
    if (seen.size >= 4 || Date.now() > deadline) break;
    const query = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", generator: "search", gsrnamespace: "6", gsrlimit: "10",
      gsrsearch: `${words} filetype:bitmap`,
      prop: "imageinfo", iiurlwidth: "500", iiprop: "url|size|extmetadata", iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist",
    });
    const res = await get(`https://commons.wikimedia.org/w/api.php?${query}`);
    const { query: q } = (await res.json()) as { query?: { pages: Page[] } };
    for (const page of (q?.pages ?? []).sort((a, b) => a.index - b.index)) {
      const ii = page.imageinfo?.[0];
      const licence = ii?.extmetadata.LicenseShortName?.value ?? "";
      if (!ii || seen.has(page.title) || seen.size >= 4 || ii.width < 700 || !LICENCE.test(licence)) continue;
      try {
        const image = await get(ii.thumburl.split("?")[0].replace("thumb.wikimedia.org", "upload.wikimedia.org"));
        await sharp(Buffer.from(await image.arrayBuffer())).rotate().resize(360, 360, { fit: "inside" }).webp({ quality: 74 }).toFile(path.join(DIR, `m${n}.webp`));
      } catch (error) {
        console.error(`${page.title}: ${(error as Error).message}`);
        continue;
      }
      seen.add(page.title);
      found.push({ n: n++, ...m, title: page.title, pageUrl: ii.descriptionurl, width: ii.width, height: ii.height, licence,
        licenceUrl: ii.extmetadata.LicenseUrl?.value, author: ii.extmetadata.Artist?.value?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() });
    }
  }
  await writeFile(path.join(DIR, "musicals-found.json"), JSON.stringify(found, null, 1));
}
console.log(`${found.length} candidates`);
