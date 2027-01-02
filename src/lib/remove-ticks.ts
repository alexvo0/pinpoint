import type { ListTicks } from "@/app/details/ticks/route";
import { plural } from "@/lib/categories";

const num = (n: number) => n.toLocaleString("en");
/** "126 films". A list of all sorts, or of events (runs, races), says ticks. */
export const ticksNoun = (category: string | null, n: number): string => {
  const word = !category || category === "other" || category === "event" ? "things" : plural(category, n);
  return `${num(n)} ${word === "things" || word === "thing" ? (n === 1 ? "tick" : "ticks") : word}`;
};
const and = (w: string[]) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w.at(-1)}`);
const some = (n: number, one: string) => (n ? [`${num(n)} ${one}${n === 1 ? "" : "s"}`] : []);

/** What somebody should know before they go, each on a line of its own and only when there is something to say. */
export function withThem(t: ListTicks): string[] {
  const details = [...some(t.rated, "rating"), ...some(t.dated, "date"), ...some(t.noted, "note"), ...some(t.photos, "photo")], [first, ...rest] = t.less;
  return [
    ...(details.length ? [`With ${and(details)}`] : []),
    ...(first ? [`Also off ${first.name}${rest.length ? ` and ${rest.length} more` : ""}`] : []),
    ...(t.stay ? [t.stay === 1 ? "1 stays, ticked through another log" : `${num(t.stay)} stay, ticked through other logs`] : []),
  ];
}
