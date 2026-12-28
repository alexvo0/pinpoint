/** Photos on Wikimedia Commons that we may use, asked straight from the browser of who looks (Commons allows that for everybody). */
export type FreePhoto = { id: string; title: string; thumb: string; large: string; page: string; width: number; height: number; author: string | null; licence: string; licenceUrl: string | null; first: boolean };
export type Found = { photos: FreePhoto[]; left: number };

const API = "https://commons.wikimedia.org/w/api.php?format=json&origin=*&";
const FREE = /^(CC0|Public domain|CC BY(-SA)? \d\.\d( [a-z]{2,3})?)$/;
const MIN_WIDTH = 1000;
const plain = (html?: string) => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent?.replace(/\s+/g, " ").trim().slice(0, 120) || null : null);

type Info = { url: string; thumburl: string; descriptionurl: string; width: number; height: number; extmetadata: Record<string, { value: string } | undefined> };
type Page = { pageid: number; title: string; index?: number; imageinfo?: Info[] };

async function ask(params: Record<string, string>): Promise<Page[]> {
  const res = await fetch(API + new URLSearchParams({ action: "query", prop: "imageinfo", iiprop: "url|size|extmetadata", iiurlwidth: "500", ...params }));
  if (!res.ok) throw new Error(`Commons answered ${res.status}`);
  const json = (await res.json()) as { query?: { pages?: Record<string, Page> } };
  return Object.values(json.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}
/** The photo Wikidata, and so Wikipedia, uses for it. */
async function chosen(qid: string): Promise<string[]> {
  const res = await fetch(`https://www.wikidata.org/w/api.php?format=json&origin=*&action=wbgetclaims&property=P18&entity=${qid}`);
  const json = (await res.json()) as { claims?: { P18?: { mainsnak: { datavalue?: { value: string } } }[] } };
  return (json.claims?.P18 ?? []).flatMap((c) => c.mainsnak.datavalue?.value ?? []);
}

export async function findPhotos(q: string, qid: string | null): Promise<Found> {
  const [best, found] = await Promise.all([
    qid ? chosen(qid).then((t) => (t.length ? ask({ titles: t.map((x) => `File:${x}`).join("|") }) : [])).catch(() => []) : [],
    ask({ generator: "search", gsrnamespace: "6", gsrlimit: "40", gsrsearch: `${q} filetype:bitmap` }),
  ]);
  const ids = new Set(best.map((p) => p.pageid)), all = [...best, ...found.filter((p) => !ids.has(p.pageid))];
  const photos = all.flatMap((p): FreePhoto[] => {
    const i = p.imageinfo?.[0], m = i?.extmetadata, licence = m?.LicenseShortName?.value ?? "", author = plain(m?.Artist?.value), url = m?.LicenseUrl?.value ?? null;
    if (!i || !FREE.test(licence) || i.width < MIN_WIDTH || i.width < i.height * 1.15) return [];
    if (!/^(CC0|Public domain)$/.test(licence) && (!author || !url)) return [];
    return [{ id: String(p.pageid), title: p.title.replace(/^File:|\.\w+$/g, ""), thumb: i.thumburl, large: i.url, page: i.descriptionurl, width: i.width, height: i.height, author, licence, licenceUrl: url, first: ids.has(p.pageid) }];
  });
  return { photos, left: all.length - photos.length };
}
