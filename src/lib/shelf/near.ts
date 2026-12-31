/** Distances and likeness as the database works them out, so that a thing from a file falls in the right place between its rows. */

const RAD = Math.PI / 180;
/** On a ball, as the order "nearest first" has it. */
export function onBall(lat: number, lng: number): (lat: number, lng: number) => number {
  const a = lat * RAD, b = lng * RAD, cos = Math.cos(a);
  return (y, x) => {
    const q = y * RAD, h = Math.sin((q - a) / 2) ** 2 + cos * Math.cos(q) * Math.sin((x * RAD - b) / 2) ** 2;
    return 2 * 6371008.7714150598 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
}
/** On the earth as it is (Vincenty), as st_distance() has it. */
export function onEarth(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const a = 6378137, f = 1 / 298.257223563, b = a * (1 - f), L = (lng2 - lng1) * RAD;
  const u1 = Math.atan((1 - f) * Math.tan(lat1 * RAD)), u2 = Math.atan((1 - f) * Math.tan(lat2 * RAD));
  const s1 = Math.sin(u1), c1 = Math.cos(u1), s2 = Math.sin(u2), c2 = Math.cos(u2);
  let l = L, ss = 0, cs = 1, sigma = 0, c2a = 1, cm = 0;
  for (let i = 0; i < 100; i++) {
    const sl = Math.sin(l), cl = Math.cos(l);
    ss = Math.hypot(c2 * sl, c1 * s2 - s1 * c2 * cl);
    if (!ss) return 0;
    cs = s1 * s2 + c1 * c2 * cl; sigma = Math.atan2(ss, cs);
    const sa = (c1 * c2 * sl) / ss;
    c2a = 1 - sa * sa; cm = c2a ? cs - (2 * s1 * s2) / c2a : 0;
    const C = (f / 16) * c2a * (4 + f * (4 - 3 * c2a)), was = l;
    l = L + (1 - C) * f * sa * (sigma + C * ss * (cm + C * cs * (2 * cm * cm - 1)));
    if (Math.abs(l - was) < 1e-12) break;
  }
  const u = (c2a * (a * a - b * b)) / (b * b), A = 1 + (u / 16384) * (4096 + u * (-768 + u * (320 - 175 * u))), B = (u / 1024) * (256 + u * (-128 + u * (74 - 47 * u)));
  return b * A * (sigma - B * ss * (cm + (B / 4) * (cs * (2 * cm * cm - 1) - (B / 6) * cm * (4 * ss * ss - 3) * (4 * cm * cm - 3))));
}

/** The groups of three letters of a text, word by word. */
export function threes(text: string): string[] {
  const all: string[] = [];
  for (const w of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
    const p = `  ${w} `;
    for (let i = 0; i < p.length - 2; i++) all.push(p.slice(i, i + 3));
  }
  return all;
}
const near = (same: number, a: number, b: number) => (a + b - same > 0 ? Math.fround(same / (a + b - same)) : 0);
/** similarity() of pg_trgm. */
export function alike(a: string, b: string): number {
  const x = new Set(threes(a)), y = new Set(threes(b));
  let same = 0;
  for (const t of x) if (y.has(t)) same++;
  return near(same, x.size, y.size);
}
/** word_similarity() of pg_trgm: how well the words fit the best stretch of the text. */
export function wordsAlike(words: Set<string>, all: string[]): number {
  const at = new Map<string, number>();
  let count = 0, size = 0, lower = -1, most = 0;
  for (let i = 0; i < all.length; i++) {
    const t = all[i], found = words.has(t);
    if (lower >= 0 || found) {
      if (!at.has(t)) { size++; if (found) count++; }
      at.set(t, i);
    }
    if (!found) continue;
    if (lower === -1) { lower = i; size = 1; }
    let best = near(count, words.size, size), c = count, s = size;
    const was = lower;
    for (let l = lower; l <= i; l++) {
      const now = near(c, words.size, s);
      if (now > best) { best = now; size = s; lower = l; count = c; }
      if (at.get(all[l]) === l) { s--; if (words.has(all[l])) c--; }
    }
    if (best > most) most = best;
    for (let l = was; l < lower; l++) if (at.get(all[l]) === l) at.delete(all[l]);
  }
  return most;
}
/** strict_word_similarity() of pg_trgm: the same, but only stretches of whole words. */
export function wholeWordsAlike(words: Set<string>, text: string): number {
  const each = (text.match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => threes(w));
  let most = 0;
  for (let i = 0; i < each.length; i++) {
    const seen = new Set<string>();
    let same = 0;
    for (let j = i; j < each.length; j++) {
      for (const t of each[j]) if (!seen.has(t)) { seen.add(t); if (words.has(t)) same++; }
      most = Math.max(most, near(same, words.size, seen.size));
    }
  }
  return most;
}
