import type { NameAnswer, NameList, NewName } from "@/lib/admin-types";
import { LITTLE, sameWords } from "./own-lists.ts";
import { plain } from "./list-words.ts";

export type Said = { answer: NameAnswer["answer"]; into?: { id: string; name: string } };
/** All words of ours were typed: "Moulin Rouge London" has "Moulin Rouge!". */
const holds = (typed: string, ours: string) => { const all = plain(typed).split(" "), own = plain(ours).split(" ").filter((w) => !LITTLE.has(w)); return own.length > 0 && own.join("").length >= 5 && own.every((w) => all.includes(w)); };
/** The answer we fill in, or null when somebody has to choose. */
export function firstAnswer(n: NewName, lists: NameList[]): Said | null {
  const [same] = n.same;
  if (same?.sure) return { answer: "have", into: same };
  if (n.found) {
    if (n.found.type === n.type) return { answer: "add" };
    const to = lists.find((l) => l.type === n.found!.type && l.id !== n.list_id);
    return to ? { answer: "move", into: to } : null;
  }
  const close = n.same.find((s) => sameWords(n.name, s.name) || holds(n.name, s.name));
  return n.looked && close ? { answer: "have", into: close } : null;
}
export const toSend = (n: NewName, said: Said): NameAnswer => ({ list: n.list_id, things: n.things, answer: said.answer, ...(said.into && { into: said.into.id }),
  ...(n.found && ((said.answer === "add" && n.found.type === n.type) || said.answer === "move") && { found: n.found }) });
