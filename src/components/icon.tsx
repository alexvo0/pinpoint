import {
  Bank, BookOpen, Buildings, Car, Cube, FilmSlate, FlagCheckered, ForkKnife, Globe, Hamburger,
  MapPin, MaskHappy, Mountains, MusicNotes, SoccerBall, Train, Tree, Trophy,
} from "@phosphor-icons/react/dist/ssr";
import { category, hueVars, type IconName } from "@/lib/categories";

const ICONS: Record<IconName, typeof Globe> = {
  Bank, BookOpen, Buildings, Car, Cube, FilmSlate, FlagCheckered, ForkKnife, Globe, Hamburger,
  MapPin, MaskHappy, Mountains, MusicNotes, SoccerBall, Train, Tree, Trophy,
};

/** Category icon in its soft tile: deep colour on the tint, two tones. */
export function CategoryTile({ categoryKey, size = 40 }: { categoryKey: string | null; size?: number }) {
  const c = category(categoryKey);
  const v = hueVars(c.hue);
  const I = ICONS[c.icon];
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-tile"
      style={{ width: size, height: size, background: v.tint, color: v.deep }}>
      <I size={Math.round(size * 0.55)} weight="duotone" />
    </span>
  );
}
