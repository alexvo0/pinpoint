import type { Hue, IconName } from "@/lib/categories";

const LOOK: Record<string, [IconName, Hue]> = {
  travel: ["Globe", "travel"], food: ["ForkKnife", "food"], sports: ["Trophy", "football"], cars: ["Car", "cars"], films: ["FilmSlate", "film"],
  books: ["BookOpen", "book"], culture: ["Bank", "art"], games: ["GameController", "lego"], music: ["MusicNotes", "music"],
  running: ["PersonSimpleRun", "cycling"], nature: ["Tree", "nature"],
};
/** The icon and colour of a theme, by its key. */
export const themeLook = (key: string): [IconName, Hue] => LOOK[key] ?? ["Shapes", "any"];
