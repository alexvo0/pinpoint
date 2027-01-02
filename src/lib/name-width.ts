/** Widths of the letters of our font (Geist, medium) in hundredths of the font size, from the space to the tilde. */
const WIDTHS = [24,23,36,51,64,81,65,19,29,29,43,56,21,42,21,49,67,41,63,62,63,64,60,53,62,61,30,30,55,54,55,57,92,69,69,71,70,61,59,71,72,28,61,66,58,89,74,75,66,74,68,65,57,69,69,97,63,59,56,36,47,36,44,56,26,56,61,56,61,58,41,61,59,26,28,61,28,88,59,59,61,61,39,54,41,59,56,83,61,55,55,39,27,39,52];

/** About how wide a name is, in times the font size. With it CSS makes a long name just small enough to stay on one line. */
export function nameWidth(name: string): number {
  let sum = 0;
  for (const c of name.normalize("NFD").replace(/\p{M}/gu, "")) sum += WIDTHS[c.codePointAt(0)! - 32] ?? (c > "\u2e00" ? 100 : 62);
  return Math.max(1, Math.ceil(sum * 1.01) / 100);
}

/** The size at which a name fits on one line, from 16 down to 14 px. The box around it is a container (`container-type: inline-size`). */
export const fitName = (name: string): string => `clamp(14px, calc(100cqw / ${nameWidth(name)}), 16px)`;

/** The name of a list in a row may stand on two lines, but not for want of a few pixels: then it gets a little smaller. `less`: what stands beside it, in pixels. */
export const fitList = (name: string, less = 0): string => `clamp(15px, calc((100cqw - ${less}px) / ${nameWidth(name)}), 16px)`;

/** The room for a name on a phone, beside a flag and a tick, at the smallest size. */
const ROOM = 235, SMALLEST = 14;
/** An airport can do without "International" when its name doesn't fit on a phone. */
export const shortName = (name: string): string =>
  nameWidth(name) * SMALLEST > ROOM ? name.replace(/ International (?=Airport$)/, " ") : name;
