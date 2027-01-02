import { plain } from "./list-words.ts";
import type { NAME_KINDS } from "./name-files.ts";

// What people write for a title that everybody knows: "LOTR 1", "HP and the goblet of fire", "GoT" (Alex, 1 Jan 2027).
// Only what has one clear meaning goes in here. Titles stand as Wikidata has them, because that is what our name files hold.
type Kind = (typeof NAME_KINDS)[number];
/** called: how people begin. titles: in the order people count them. */
const SERIES: { kind: Kind; called: string[]; titles: string[] }[] = [
  { kind: "film", called: ["lotr", "lord of the rings"], titles: ["The Lord of the Rings: The Fellowship of the Ring", "The Lord of the Rings: The Two Towers", "The Lord of the Rings: The Return of the King"] },
  { kind: "book", called: ["lotr", "lord of the rings"], titles: ["The Fellowship of the Ring", "The Two Towers", "The Return of the King"] },
  { kind: "film", called: ["hobbit"], titles: ["The Hobbit: An Unexpected Journey", "The Hobbit: The Desolation of Smaug", "The Hobbit: The Battle of the Five Armies"] },
  ...(["film", "book"] as const).map((kind) => ({ kind, called: ["hp", "harry potter"], titles: ["the Philosopher's Stone", "the Chamber of Secrets", "the Prisoner of Azkaban", "the Goblet of Fire", "the Order of the Phoenix", "the Half-Blood Prince", ...(kind === "film" ? ["the Deathly Hallows – Part 1", "the Deathly Hallows – Part 2"] : ["the Deathly Hallows"])].map((t) => `Harry Potter and ${t}`) })),
  { kind: "film", called: ["sw", "star wars"], titles: ["I – The Phantom Menace", "II – Attack of the Clones", "III – Revenge of the Sith", "IV – A New Hope", "V – The Empire Strikes Back", "VI – Return of the Jedi", "VII – The Force Awakens", "VIII – The Last Jedi", "IX – The Rise of Skywalker"].map((t) => `Star Wars: Episode ${t}`) },
  { kind: "film", called: ["potc", "pirates of the caribbean", "pirates"], titles: ["The Curse of the Black Pearl", "Dead Man's Chest", "At World's End", "On Stranger Tides", "Dead Men Tell no Tales"].map((t) => `Pirates of the Caribbean: ${t}`) },
  { kind: "film", called: ["indiana jones", "indy"], titles: ["Raiders of the Lost Ark", ...["Temple of Doom", "Last Crusade", "Kingdom of the Crystal Skull", "Dial of Destiny"].map((t) => `Indiana Jones and the ${t}`)] },
  { kind: "film", called: ["hunger games", "thg"], titles: ["The Hunger Games", "The Hunger Games: Catching Fire", "The Hunger Games: Mockingjay – Part 1", "The Hunger Games: Mockingjay – Part 2"] },
  { kind: "film", called: ["mi", "mission impossible"], titles: ["Mission: Impossible", "Mission: Impossible 2", "Mission: Impossible III", "Mission: Impossible – Ghost Protocol", "Mission: Impossible – Rogue Nation", "Mission: Impossible – Fallout", "Mission: Impossible – Dead Reckoning Part One", "Mission: Impossible – The Final Reckoning"] },
  { kind: "film", called: ["bttf", "back to the future"], titles: ["Back to the Future", "Back to the Future Part II", "Back to the Future Part III"] },
  { kind: "film", called: ["gotg", "guardians of the galaxy"], titles: ["Guardians of the Galaxy", "Guardians of the Galaxy Vol. 2", "Guardians of the Galaxy Vol. 3"] },
  { kind: "film", called: ["matrix"], titles: ["The Matrix", "The Matrix Reloaded", "The Matrix Revolutions", "The Matrix Resurrections"] },
  { kind: "film", called: ["bourne"], titles: ["The Bourne Identity", "The Bourne Supremacy", "The Bourne Ultimatum", "The Bourne Legacy", "Jason Bourne"] },
  { kind: "film", called: ["shrek"], titles: ["Shrek", "Shrek 2", "Shrek the Third", "Shrek Forever After"] },
  { kind: "film", called: ["twilight"], titles: ["Twilight", "The Twilight Saga: New Moon", "The Twilight Saga: Eclipse", "The Twilight Saga: Breaking Dawn – Part 1", "The Twilight Saga: Breaking Dawn – Part 2"] },
  { kind: "film", called: ["rambo"], titles: ["First Blood", "Rambo: First Blood Part II", "Rambo III", "Rambo", "Rambo: Last Blood"] },
  { kind: "film", called: ["avengers"], titles: ["The Avengers", "Avengers: Age of Ultron", "Avengers: Infinity War", "Avengers: Endgame"] },
];
const SHORT: [kind: Kind, short: string, title: string][] = [
  ["film", "tdk", "The Dark Knight"], ["film", "se7en", "Seven"], ["film", "tdkr", "The Dark Knight Rises"], ["film", "ouatih", "Once Upon a Time in Hollywood"], ["film", "ouatitw", "Once Upon a Time in the West"], ["film", "eeaao", "Everything Everywhere All at Once"],
  ["film", "t2", "Terminator 2: Judgment Day"], ["film", "twbb", "There Will Be Blood"], ["film", "ncfom", "No Country for Old Men"], ["film", "wows", "The Wolf of Wall Street"],
  ["series", "got", "Game of Thrones"], ["series", "hotd", "House of the Dragon"], ["series", "himym", "How I Met Your Mother"], ["series", "tbbt", "The Big Bang Theory"], ["series", "bcs", "Better Call Saul"], ["series", "tlou", "The Last of Us"], ["series", "iasip", "It's Always Sunny in Philadelphia"],
  ["video_game", "gta 5", "Grand Theft Auto V"], ["video_game", "gta v", "Grand Theft Auto V"], ["video_game", "rdr2", "Red Dead Redemption 2"], ["video_game", "rdr 2", "Red Dead Redemption 2"], ["video_game", "botw", "The Legend of Zelda: Breath of the Wild"], ["video_game", "tlou", "The Last of Us"],
];
const NUMBERS: Record<string, string> = Object.fromEntries([["i", "one"], ["ii", "two"], ["iii", "three"], ["iv", "four"], ["v", "five"], ["vi", "six"], ["vii", "seven"], ["viii", "eight"], ["ix", "nine"]].flatMap((w, i) => w.map((x) => [x, String(i + 1)])));
const COUNTS = new Set(["part", "deel", "episode", "chapter", "volume", "vol", "film", "movie", "no", "nr"]), SMALL = new Set(["the", "a", "an", "and", "of"]);
const wordsOf = (s: string) => plain(s).split(" ").filter(Boolean);
/** "Part II" and "Vol. 2" are both 2. The first word is never a number: "I, Robot". */
export const counted = (words: string[]): string[] => words.filter((w, i) => !(i > 0 && COUNTS.has(w) && i < words.length - 1 && /^\d+$/.test(NUMBERS[words[i + 1]] ?? words[i + 1]))).map((w, i) => (i > 0 ? NUMBERS[w] ?? w : w));

/** The full titles that can be meant by what somebody typed, of these kinds: none when it is no short name of ours. */
export function fullTitles(typed: string, kinds: readonly string[]): string[] {
  const all = wordsOf(typed), own = SMALL.has(all[0]) ? all.slice(1) : all, text = own.join(" ");
  return [...new Set([
    ...SHORT.filter(([k, s]) => kinds.includes(k) && s === text).map(([, , t]) => t),
    ...SERIES.filter((s) => kinds.includes(s.kind)).flatMap(({ called, titles }) => {
      const at = called.filter((c) => text.startsWith(`${c} `)).sort((a, b) => b.length - a.length)[0];
      if (!at) return [];
      const [, ...rest] = counted(["", ...text.slice(at.length + 1).split(" ")]);
      if (rest.length === 1 && /^\d+$/.test(rest[0])) return titles.slice(Number(rest[0]) - 1, Number(rest[0]));
      // "LOTR return of the king": every word of it in one title only.
      const say = rest.filter((w) => !SMALL.has(w)), hits = say.length ? titles.filter((t) => { const w = counted(wordsOf(t)); return say.every((x) => w.includes(x)); }) : [];
      return hits.length === 1 ? hits : [];
    }),
  ])];
}

/** For a search, whatever it is in: "lotr" and "lotr 1" in full, all else as it is. Only short names of four letters or more, because "HP" and "GoT" are also other things. */
export function spelled(typed: string): string {
  const [first, ...rest] = wordsOf(typed);
  if (!first || first.length < 4) return typed;
  const title = SHORT.find(([, s]) => s === [first, ...rest].join(" "))?.[2]; if (title) return title;
  const serie = SERIES.find((s) => s.called[1] && s.called[0] === first); if (!serie) return typed;
  return fullTitles(typed, [serie.kind])[0] ?? [serie.called[1], ...rest].join(" ");
}
