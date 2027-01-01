import { littleKnown, sortOut } from "@/lib/import-goes";
import { NAME_KINDS, type NameRow } from "@/lib/name-files";
import { autoPick, fitOf, MAX_NAMES, type NameMatch } from "@/lib/own-lists";

type InFiles = (names: string[], kinds: string[]) => Promise<Record<string, NameRow[]>>;
const TITLE = new Set<string>(NAME_KINDS);
/** What each name is on a list of these kinds. Films, books and artists that are no thing of ours yet stand in our name files. */
export async function sortNames(types: string[], { rows, country }: { rows: NameMatch[]; country: string | null }, years: Map<string, number>, inFiles: InFiles, /** What is called nearly that, for names that are not there or little known. */ inNear?: InFiles): Promise<ReturnType<typeof sortOut>> {
  const fit = fitOf(rows, types, country), files = types.filter((t) => TITLE.has(t)), out = new Map<string, NameRow[]>();
  const open = files.length ? rows.filter((m) => { const a = autoPick(m, fit); return !a || a === "new"; }).map((m) => m.name) : [];
  for (let i = 0; i < open.length; i += MAX_NAMES) for (const [name, hit] of Object.entries(await inFiles(open.slice(i, i + MAX_NAMES), files))) out.set(name, hit);
  const close = new Map<string, NameRow[]>(), gone = inNear ? open.filter((n) => littleKnown(out.get(n) ?? [])).slice(0, 300) : [];
  for (let i = 0; i < gone.length; i += 100) for (const [name, hit] of Object.entries(await inNear!(gone.slice(i, i + 100), files))) close.set(name, hit);
  return sortOut(rows, fit, out, years, close);
}
