/** The parts below a list in one line: "Ironman, Ironman 70.3 and 1 more". Names go on while the line stays short enough for a phone. */
export function partNames(names: string[], most = 34): string {
  let n = 1;
  while (n < names.length && names.slice(0, n + 1).join(", ").length <= most) n++;
  const first = names.slice(0, n), rest = names.length - n;
  return rest ? `${first.join(", ")} and ${rest} more` : first.length > 1 ? `${first.slice(0, -1).join(", ")} and ${first.at(-1)}` : first.join("");
}
