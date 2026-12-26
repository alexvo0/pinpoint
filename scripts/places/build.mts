import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { cellPath, INDEX_FILE, placeCell, plainWords, type PlaceIndex, type PlaceRow } from "../../src/lib/place-files.ts";
import type { PlaceCity } from "./cities.mts";

/** A place as pull.py writes it. */
export type Pulled = { id: string; name: string; kind: string | null; group: string | null; address: string | null; city: string | null; country: string | null; lat: number; lng: number; sure: number };

/** Groups of places somebody visits for themselves, and single kinds out of the others. */
const GROUPS = new Set(["food_and_drink", "arts_and_entertainment", "sports_and_recreation", "lodging", "cultural_and_historic", "geographic_entities"]);
const ALSO = new Set(["bookstore", "comic_books_store", "music_and_dvd_store", "second_hand_store", "second_hand_clothing_store", "antique_store", "farmers_market", "flea_market", "public_market",
  "cheese_shop", "toy_store", "department_store", "shopping_mall", "spa", "sauna", "library", "public_plaza", "train_station"]);
/** People and companies rather than places, and what nobody means when they type a word. */
const NOT = /^(sport_league|amateur_sport_team|professional_sport_team|.*_instructor|fitness_trainer|religious_organization|adult_entertainment.*|strip_club|erotic_massage_venue|lottery_vendor|professional_sport_league|amateur_sport_league|fraternal_organization|psychic.*|astrological.*|betting_center|social_club|ticket_office_or_booth|choir|geographic_entities|holiday_rental_home|service_apartment|airport_lounge)$/;
export const wanted = (p: Pick<Pulled, "group" | "kind">) => !!p.kind && !NOT.test(p.kind) && (GROUPS.has(p.group ?? "") || ALSO.has(p.kind));

/** "CAFE DE JAREN" is a shout; a name in capitals of up to four letters is often meant ("MOCO"). */
export const calm = (s: string) => (s.length > 4 && s === s.toUpperCase() && /\p{L}{3}/u.test(s)
  ? s.replace(/\p{L}[\p{L}\p{M}]*/gu, (w, i: number) => (i > 0 && /^(VAN|DE|DER|DEN|HET|DU|DES|LA|LE|OF|AND)$/.test(w) || /['’]$/.test(s.slice(0, i)) && w.length === 1 ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())) : s);

/** "Nieuwe Doelenstraat 20-20" is number 20. */
const street = (s: string) => calm(s.trim()).replace(/\b(\d+)-\1\b/g, "$1").slice(0, 200);

const KIND: Record<string, string> = {
  movie_theater: "cinema", music_and_dvd_store: "record shop", bookstore: "bookshop", comic_books_store: "comic shop", second_hand_store: "second-hand shop", second_hand_clothing_store: "second-hand clothes shop",
  antique_store: "antique shop", public_plaza: "square", stadium_arena: "stadium", theatre_venue: "theatre", bar_and_grill_restaurant: "bar and grill", food_and_drink: "food and drink",
  christian_place_of_worship: "church", anglican_or_episcopal_place_of_worship: "church", roman_catholic_place_of_worship: "church", baptist_place_of_worship: "church", protestant_place_of_worship: "church", pentecostal_place_of_worship: "church",
  muslim_place_of_worship: "mosque", jewish_place_of_worship: "synagogue", hindu_place_of_worship: "hindu temple", buddhist_place_of_worship: "buddhist temple", sikh_place_of_worship: "sikh temple",
  sculpture_statue: "statue", smoothie_juice_bar: "juice bar", texmex_restaurant: "tex-mex restaurant",
};
export const kindName = (kind: string) => KIND[kind] ?? kind.replace(/_/g, " ");

const words = (s: string, skip: Set<string>) => plainWords(s).split(" ").filter((w) => !skip.has(w));
// Said of a name now and then: "Grand Café De Jaren" is "De Jaren".
const LOOSE = ["the", "de", "het", "le", "la", "cafe", "grand", "restaurant", "bar", "bv", "ltd"];

/**
 * Each place once. The same name within some 150 metres or at the same address is one place, and so are a name and a longer one that
 * starts or ends with it at the same address. The surest one stays, and of equals the one with an address.
 */
export function oneOfEach(all: Pulled[], cities: PlaceCity[]): Pulled[] {
  const skip = new Set([...LOOSE, ...cities.flatMap((c) => [c.name, ...(c.also ?? [])]).map(plainWords)]);
  const near = new Map<string, { key: string; street: string; p: Pulled }[]>(), out: Pulled[] = [], doors = new Set<string>();
  const box = (p: Pulled, dy = 0, dx = 0) => `${Math.floor(p.lat / 0.0015) + dy} ${Math.floor(p.lng / 0.0025) + dx}`;
  const sorted = [...all].sort((a, b) => b.sure - a.sure || Number(!!b.address) - Number(!!a.address) || (a.id < b.id ? -1 : 1));
  for (const p of sorted) {
    const key = words(p.name, skip).join("") || plainWords(p.name).replace(/ /g, ""), street = plainWords(p.address ?? "").replace(/ /g, "");
    // With a number in it, or it is only a street. The spot on the map may be off by streets, so the piece of the map says which city.
    const door = /\d/.test(street) ? `${key} ${street} ${Math.round(p.lat * 5)} ${Math.round(p.lng * 3)}` : "";
    let twin = !!door && doors.has(door);
    for (let dy = -1; dy < 2 && !twin; dy++) for (let dx = -1; dx < 2 && !twin; dx++) {
      twin = (near.get(box(p, dy, dx)) ?? []).some((o) => o.key === key
        || !!street && o.street === street && Math.min(o.key.length, key.length) > 4 && (o.key.startsWith(key) || o.key.endsWith(key) || key.startsWith(o.key) || key.endsWith(o.key)));
    }
    if (twin) continue;
    if (door) doors.add(door);
    const at = box(p), here = near.get(at);
    if (here) here.push({ key, street, p }); else near.set(at, [{ key, street, p }]);
    out.push(p);
  }
  return out;
}

/** The files as they go into the bucket: one per piece of the map, and last the index that points at them. */
export function toFiles(release: string, rows: Pulled[], cities: PlaceCity[]): { index: PlaceIndex; files: Map<string, Buffer> } {
  const cells = new Map<string, PlaceRow[]>();
  for (const p of rows) {
    const cell = placeCell(p.lat, p.lng), here = cells.get(cell) ?? [];
    // The first ten signs of the id tell places apart, together with the name and the spot, and keep the files a third smaller.
    here.push([p.id.replace(/-/g, "").slice(0, 10), calm(p.name.trim()).slice(0, 200), kindName(p.kind!), street(p.address ?? ""), calm(p.city?.trim() ?? "").slice(0, 100), /^[A-Z]{2}$/.test(p.country ?? "") ? p.country! : "", p.lat, p.lng]);
    if (here.length === 1) cells.set(cell, here);
  }
  const texts = [...cells].sort(([a], [b]) => (a < b ? -1 : 1)).map(([cell, list]) => [cell, JSON.stringify(list.sort((a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : a[1] < b[1] ? -1 : 1)))] as const);
  // Another city or another rule makes other files of the same release, so what is in them is in the name.
  const hash = createHash("sha256");
  for (const [, text] of texts) hash.update(text);
  release = `${release}-${hash.digest("hex").slice(0, 8)}`;
  const files = new Map(texts.map(([cell, text]) => [cellPath(release, cell), gzipSync(text, { level: 9 })]));
  const index: PlaceIndex = {
    release, places: rows.length, cities: cities.map(({ name, also, lat, lng }) => ({ name, ...(also && { also }), lat, lng })),
    files: Object.fromEntries([...cells.keys()].map((cell) => [cell, files.get(cellPath(release, cell))!.length])),
  };
  files.set(INDEX_FILE, Buffer.from(JSON.stringify(index)));
  return { index, files };
}
