// What a list of ours says when a search finds nothing on it and nothing can be added either (Alex, 29 Dec 2026): why, in one line.

const WHY: Record<string, string> = {
  "countries-of-the-world": "All 197 countries are on this list", continents: "All seven continents are on this list", "capital-cities": "Only capital cities are on this list",
  "european-heritage-label-sites": "Only sites with the EU\u2019s label are on this list", "european-capitals-of-culture": "Only cities that held the title are on this list",
  "wonders-of-the-world": "Only the chosen wonders are on this list", "new-7-wonders-of-nature": "Only the chosen seven are on this list", "stirling-prize-buildings": "Only winners are on this list",
  "michelin-star-restaurants": "Only places with a star now are on this list", "michelin-three-star-restaurants": "Only places with three stars are on this list", "the-world-s-50-best-restaurants": "Only this year\u2019s 50 are on this list",
  "formula-1-circuits": "Only circuits of Formula 1 are on this list", "world-marathon-majors": "Only the eight Majors are on this list", superhalfs: "Only the six SuperHalfs are on this list", "the-modern-season": "Only these 50 events are on this list", "test-cricket-grounds": "Only grounds with a men\u2019s Test are on this list",
  "mlb-ballparks": "Only homes of MLB clubs are on this list", "nba-arenas": "Only homes of NBA clubs are on this list", "nfl-stadiums": "Only homes of NFL clubs are on this list", "nhl-arenas": "Only homes of NHL clubs are on this list",
};

/** Null when we have nothing better to say than that it isn't there. */
export function whyClosed(slug: string, kind: string | null, name: string): string | null {
  if (WHY[slug]) return WHY[slug];
  if (kind === "whs") return "Only UNESCO\u2019s own sites are on this list";
  if (/\bwinners$/i.test(name)) return "Only winners are on this list";
  return /^(top|best)\b/i.test(name) ? "Only our own choice is on this list" : null;
}
