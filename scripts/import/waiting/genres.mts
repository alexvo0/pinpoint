import { perItem } from "../catalogues/museums.mts";

/**
 * The genres of an artist, in the short set of words people use. From Wikidata (P136 and the English description), and
 * kept in `attributes.genres`, the main one first. The words are what people see.
 */
const POP = "Pop", ROCK = "Rock", METAL = "Metal", PUNK = "Punk", INDIE = "Indie", HIPHOP = "Hip-hop", SOUL = "Soul and R&B",
  DANCE = "Dance and electronic", COUNTRY = "Country", FOLK = "Folk", JAZZ = "Jazz", BLUES = "Blues", REGGAE = "Reggae", LATIN = "Latin",
  AFRO = "Afrobeats", SCHLAGER = "Schlager", CLASSICAL = "Classical", KPOP = "K-pop", JPOP = "J-pop";

/** A genre that says one thing only: "folk metal" is metal, "alternative hip-hop" is hip-hop. */
const ONLY: [RegExp, string][] = [
  [/k-pop|korean pop/i, KPOP], [/j-pop|japanese pop|anime song|kayōkyoku/i, JPOP],
  [/metal|metalcore|grindcore|deathcore|neue deutsche härte/i, METAL],
  [/hip.?hop|\brap\b|rapping|\btrap\b|\bdrill\b|\bgrime\b|g-funk|crunk|horrorcore|dirty south/i, HIPHOP],
  [/schlager|levenslied|palingsound/i, SCHLAGER],
];
/** Every one that fits: "folk rock" is both. */
const EACH: [RegExp, string][] = [
  [/(?<!post-)punk|\bemo\b|post-hardcore|hardcore punk/i, PUNK],
  [/\bindie|\balternative\b/i, INDIE],
  [/\brock\b|rockabilly|grunge|britpop|new wave|post-punk|shoegaze/i, ROCK],
  [/\bpop\b|popular music|europop|electropop|adult contemporary|ballad|\bchanson\b|easy listening|nederpop/i, POP],
  [/\bsoul\b|r&b|rhythm and blues|\bfunk\b|gospel|motown|new jack swing|doo-wop/i, SOUL],
  [/electronic|electronica|\bhouse\b|techno|trance|dance music|\bedm\b|eurodance|disco|hardstyle|dubstep|drum and bass|ambient|\belectro\b|gabber|happy hardcore|\brave\b|downtempo|trip hop/i, DANCE],
  [/\bcountry\b|americana|bluegrass/i, COUNTRY],
  [/\bfolk|celtic|\bfado\b/i, FOLK],
  [/jazz|\bswing\b|bebop|\bbop\b|big band/i, JAZZ],
  [/(?<!rhythm and )\bblues\b/i, BLUES],
  [/reggae(?!ton)|\bska\b|dancehall|rocksteady|\bdub music/i, REGGAE],
  [/\blatin\b|reggaeton|salsa|bachata|cumbia|samba|bossa nova|tango|mariachi|ranchera|bolero|música/i, LATIN],
  [/afrobeat|amapiano|kwaito|afropop|african popular/i, AFRO],
  [/classical\b|\bopera\b|symphony|baroque|chamber music|operetta/i, CLASSICAL],
];
/** What only the description says this way. */
const DESCRIBED: [RegExp, string][] = [
  [/\brapper\b/i, HIPHOP], [/\bdj\b|disc jockey/i, DANCE], [/south korean .*(boy band|boy group|girl group|idol)/i, KPOP], [/japanese .*idol/i, JPOP],
  [/operatic|soprano|mezzo|baritone|countertenor/i, CLASSICAL],
];

const of = (label: string): string[] => {
  const only = ONLY.filter(([words]) => words.test(label));
  return (only.length ? only : EACH.filter(([words]) => words.test(label))).map(([, genre]) => genre);
};

/** Per thing, from its Wikidata id and its description. Without a known genre it is not in the answer. */
export async function genresOf(things: { key: string; description: string }[]): Promise<Map<string, string[]>> {
  const rows = await perItem(things.map((t) => t.key), "?i wdt:P136 ?g");
  const labels = new Map((await perItem([...new Set(rows.map((r) => r.g))], '?i rdfs:label ?l FILTER(LANG(?l) IN ("en", "mul"))')).map((r) => [r.i, r.l]));
  const said = new Map<string, string[]>();
  for (const r of rows.sort((a, b) => a.i.localeCompare(b.i) || a.g.localeCompare(b.g))) said.set(r.i, [...(said.get(r.i) ?? []), labels.get(r.g) ?? ""]);

  const found = new Map<string, string[]>();
  for (const { key, description } of things) {
    const mentions = new Map<string, number>();
    const count = (genre: string) => mentions.set(genre, (mentions.get(genre) ?? 0) + 1);
    for (const label of said.get(key) ?? []) of(label).forEach(count);
    new Set([...of(description), ...DESCRIBED.filter(([words]) => words.test(description)).map(([, g]) => g)]).forEach(count);
    // K-pop and J-pop say it already.
    if (mentions.has(KPOP) || mentions.has(JPOP)) mentions.delete(POP);
    // A Korean group with songs in Japanese is still K-pop.
    if (mentions.has(KPOP)) mentions.delete(JPOP);
    // And they say the most about somebody, so they come first.
    const first = (g: string) => (g === KPOP || g === JPOP ? 1 : 0);
    if (mentions.size) found.set(key, [...mentions].sort((a, b) => first(b[0]) - first(a[0]) || b[1] - a[1]).map(([g]) => g));
  }
  return found;
}
