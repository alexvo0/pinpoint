import {
  Bank, BookOpen, Buildings, Car, Cube, FilmSlate, FlagCheckered, ForkKnife, Globe, Hamburger,
  MapPin, MaskHappy, Mountains, MusicNotes, SoccerBall, Train, Tree, Trophy,
} from "@phosphor-icons/react/dist/ssr";
import { ListMark } from "@/components/list-mark";
import type { Mark } from "@/lib/list-mark";
import { category, hueVars, type IconName } from "@/lib/categories";

const ICONS: Record<IconName, typeof Globe> = {
  Bank, BookOpen, Buildings, Car, Cube, FilmSlate, FlagCheckered, ForkKnife, Globe, Hamburger,
  MapPin, MaskHappy, Mountains, MusicNotes, SoccerBall, Train, Tree, Trophy,
};

/** The bare category icon, in the colour around it. */
export function CategoryIcon({ categoryKey, size, weight = "duotone" }: { categoryKey: string | null; size: number; weight?: "duotone" | "fill" }) {
  const I = ICONS[category(categoryKey).icon];
  return <I size={Math.round(size)} weight={weight} aria-hidden />;
}

/** Category icon in its soft tile: deep colour on the tint, two tones. A list can carry its mark on the corner. */
export function CategoryTile({ categoryKey, size = 40, mark = null }: { categoryKey: string | null; size?: number; mark?: Mark | null }) {
  const c = category(categoryKey);
  const v = hueVars(c.hue);
  const I = ICONS[c.icon];
  const tile = (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-tile"
      style={{ width: size, height: size, background: v.tint, color: v.deep }}>
      <I size={Math.round(size * 0.55)} weight="duotone" />
    </span>
  );
  if (!mark) return tile;
  return (
    <span className="relative inline-flex shrink-0">
      {tile}
      <ListMark mark={mark} size={Math.round(size * 0.4)} className="absolute -bottom-1 -right-1" />
    </span>
  );
}
