import {
  AirplaneTilt, Bank, Barbell, Bed, Bicycle, Bird, Boat, BookOpen, Buildings, Car, Coffee, Cube, FilmSlate, FlagCheckered, Flower, ForkKnife,
  GameController, Globe, Guitar, Hamburger, MapPin, MaskHappy, Medal, MicrophoneStage, Mountains, MusicNotes, PaintBrush, PawPrint,
  PersonSimpleHike, PersonSimpleRun, PersonSimpleTaiChi, Shapes, SoccerBall, Television, Train, Tree, Trophy, Waves, Wine,
  BeerStein, Martini, IceCream, Pizza, Tent, Lighthouse, Bridge, CastleTurret, Church, Footprints, Camera, DiceFive, Dog, Fish, Star, Heart,
  Golf, PersonSimpleSki, TennisBall, Horse, Cricket, Football, Basketball, Baseball, Hockey, SteeringWheel, PersonSimpleBike, PersonSimpleSwim,
} from "@phosphor-icons/react/dist/ssr";
import { StadiumIcon } from "@/components/stadium-icon";
import { ListMark } from "@/components/list-mark";
import type { Mark } from "@/lib/list-mark";
import { hueVars, listLook, type IconName, type ListLook } from "@/lib/categories";

const ICONS: Record<IconName, typeof Globe> = {
  AirplaneTilt, Bank, Barbell, Bed, Bicycle, Bird, Boat, BookOpen, Buildings, Car, Coffee, Cube, FilmSlate, FlagCheckered, Flower, ForkKnife,
  GameController, Globe, Guitar, Hamburger, MapPin, MaskHappy, Medal, MicrophoneStage, Mountains, MusicNotes, PaintBrush, PawPrint,
  PersonSimpleHike, PersonSimpleRun, PersonSimpleTaiChi, Shapes, SoccerBall, Television, Train, Tree, Trophy, Waves, Wine,
  BeerStein, Martini, IceCream, Pizza, Tent, Lighthouse, Bridge, CastleTurret, Church, Footprints, Camera, DiceFive, Dog, Fish, Star, Heart,
  Golf, PersonSimpleSki, TennisBall, Horse, Cricket, Football, Basketball, Baseball, Hockey, SteeringWheel, PersonSimpleBike, PersonSimpleSwim, Stadium: StadiumIcon,
};

/** One bare icon by its name, in the colour around it. */
export function CategoryIcon({ name, size = 22, weight = "duotone" }: { name: IconName; size?: number; weight?: "duotone" | "fill" }) {
  const I = ICONS[name];
  return <I size={size} weight={weight} aria-hidden />;
}

/** Category icon in its soft tile: deep colour on the tint, two tones. A list can have a look of its own, and carries its mark on the corner. */
export function CategoryTile({ categoryKey, look, size = 40, mark = null }: { categoryKey: string | null; look?: ListLook | null; size?: number; mark?: Mark | null }) {
  const c = listLook(categoryKey, look);
  const v = hueVars(c.hue);
  const I = ICONS[c.icon];
  const tile = (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-tile"
      style={{ width: size, height: size, background: v.tint, color: v.deep }}>
      <I size={Math.round(size * 0.55)} weight="duotone" />
    </span>
  );
  // Nearly every list is ours, so that says nothing in a row. "About this list" tells who made it.
  if (!mark || mark === "pinpoint") return tile;
  return (
    <span className="relative inline-flex shrink-0">
      {tile}
      <ListMark mark={mark} size={Math.round(size * 0.4)} className="absolute -bottom-1 -right-1" />
    </span>
  );
}
