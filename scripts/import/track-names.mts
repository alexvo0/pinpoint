import type { EntityInput } from "./types.mts";

/**
 * Karting tracks people can tell apart (Alex, 31 Dec 2026): dozens were only called "TeamSport Go Karting" or "K1 Speed".
 * What a chain calls its own tracks is in curated/karting-names.csv, by hand from its website. Every other name that stands in
 * more than one town gets its town behind it: "Absolutely Karting Slough".
 */
export type TrackName = { Key: string; Name: string };

const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Only what it is, not what it is called. */
const NO_NAME = /^(go ?karts?|go ?karting|karting|kart|kartodromo( municipal)?|karting (track|club|center|indoor)|kartbahn|kartcenter|indoor karting)$/;

const START = /^(?:\p{Script=Latin}|[^\p{L}])+/u;
/** "LONDON" is "London"; of a town in several scripts only the part in ours. */
function townOf(e: EntityInput): string {
  const town = (START.exec(String(e.attributes?.city ?? "").trim())?.[0] ?? "").trim();
  if (!/\p{L}/u.test(town)) return "";
  return town === town.toUpperCase() && town !== town.toLowerCase() ? town.toLowerCase().replace(/(^|[\s\-/('’])\p{L}/gu, (x) => x.toUpperCase()) : town;
}
/** The first letters of its words, so "Tirana" counts as the town of "Karting Tiranë". */
const starts = (s: string) => plain(s).split(" ").filter((w) => w.length > 3).map((w) => w.slice(0, 5));

export function clearTrackNames(entities: EntityInput[], byHand: TrackName[]): EntityInput[] {
  const own = new Map(byHand.map((r) => [r.Key, r.Name]));
  const nameOf = (e: EntityInput) => own.get(e.importKey!) ?? e.name.trim();
  const towns = Map.groupBy(entities, (e) => plain(nameOf(e)));
  return entities.map((e) => {
    let name = nameOf(e);
    const town = townOf(e), same = towns.get(plain(name))!;
    const several = same.length > 1 && new Set(same.map((x) => plain(townOf(x)))).size > 1;
    if (!own.has(e.importKey!) && (several || NO_NAME.test(plain(name))) && town && !starts(town).some((w) => starts(name).includes(w)) && !plain(name).includes(plain(town))) name = `${name} ${town}`;
    if (name === e.name) return e;
    // The old name stays findable when the new one doesn't hold its words. Texts for a search engine don't.
    const words = new Set(plain(name).split(" ")), old = plain(e.name).split(" ").some((w) => !words.has(w)) && e.name.length <= 40;
    return { ...e, name, aliases: old && !e.aliases.includes(e.name) ? [...e.aliases, e.name] : e.aliases };
  });
}
