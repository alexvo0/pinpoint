import { CategoryIcon } from "@/components/icon";
import { hueVars, type Hue, type IconName } from "@/lib/categories";

/** Icon, colour, size, and where its middle is: on a phone from the middle of the top part, on a computer in percents of the screen. */
const ROUNDS: [IconName, Hue, number, [number, number], [number, number]][] = [
  ["Globe", "travel", 118, [0, 156], [18, 27]], ["SoccerBall", "football", 74, [-117, 92], [8, 62]], ["MicrophoneStage", "music", 82, [123, 98], [80, 22]],
  ["Hamburger", "food", 88, [-133, 218], [27, 76]], ["FilmSlate", "film", 72, [135, 228], [90, 58]], ["Tree", "nature", 62, [-5, 274], [72, 80]],
  ["PersonSimpleSki", "travel", 54, [1, 38], [35, 12]], ["Car", "cars", 60, [-197, 146], [63, 9]], ["MaskHappy", "art", 64, [197, 158], [92, 84]],
  ["Cube", "lego", 50, [-77, 316], [6, 90]], ["FlagCheckered", "motor", 56, [81, 318], [4, 33]], ["CastleTurret", "travel", 48, [-175, 312], [48, 91]], ["GameController", "lego", 46, [187, 306], [94, 38]],
];

/** What people keep track of, floating behind the page to sign in (Alex, 30 Dec 2026). Only to look at. */
export function Floating() {
  const all = (computer: boolean) => ROUNDS.map(([icon, hue, size, phone, desk], i) => {
    const v = hueVars(hue), z = computer ? Math.round(size * 1.15) : size;
    return (
      <span key={i} className="absolute" style={{ left: computer ? `${desk[0]}%` : `calc(50% + ${phone[0]}px)`, top: computer ? `${desk[1]}%` : phone[1], margin: `${-z / 2}px 0 0 ${-z / 2}px`, opacity: size < 57 ? 0.75 : 1 }}>
        <span className="drift inline-flex items-center justify-center rounded-full shadow-[0_10px_30px_rgb(0_0_0/.18)]" style={{ width: z, height: z, background: v.tint, color: v.deep, animationDuration: `${6 + (i % 4)}s`, animationDelay: `${-i * 1.3}s` }}>
          <CategoryIcon name={icon} size={Math.round(z / 2)} />
        </span>
      </span>
    );
  });
  return (
    <>
      <div aria-hidden className="absolute -inset-x-1/4 top-0 h-[372px] origin-top [mask-image:linear-gradient(#000_66%,transparent)] short:h-[350px] short:scale-[.8] desk:hidden">{all(false)}</div>
      <div aria-hidden className="absolute inset-0 hidden overflow-hidden desk:block">{all(true)}</div>
    </>
  );
}
