import { sameMaker, shorter, sortOut, type Told } from "@/lib/import-goes";
import { NAME_KINDS, type NameRow } from "@/lib/name-files";
import { autoPick, fitOf, MAX_NAMES, type NameMatch } from "@/lib/own-lists";

const TITLE = new Set<string>(NAME_KINDS);
type InFiles = (names: string[], kinds: string[]) => Promise<Record<string, NameRow[]>>;
/** What each name is on a list of these kinds. Films, books and artists that are no thing of ours yet stand in our name files.
 *  `told`: the file of another app says of each which one it is, so then every name is looked up there. */
export async function sortNames(types: string[], { rows, country }: { rows: NameMatch[]; country: string | null }, years: Map<string, number>, inFiles: InFiles, told: Map<string, Told> | null = null): Promise<ReturnType<typeof sortOut>> {
  const fit = fitOf(rows, types, country), files = types.filter((t) => TITLE.has(t)), out = new Map<string, NameRow[]>();
  const open = files.length ? rows.filter((m) => { const a = autoPick(m, fit); return told || !a || a === "new"; }).map((m) => m.name) : [];
  const look = async (names: string[], give: (name: string, hit: NameRow[]) => void) => { for (let i = 0; i < names.length; i += MAX_NAMES) for (const [name, hit] of Object.entries(await inFiles(names.slice(i, i + MAX_NAMES), files))) give(name, hit); };
  await look(open, (name, hit) => out.set(name, hit));
  if (told) {
    const short = new Map<string, { of: string; by?: string }[]>();
    for (const of of open) {
      const says = told.get(of), s = !out.has(of) && says ? shorter(of, says) : null;
      if (s) short.set(s.name, [...(short.get(s.name) ?? []), { of, ...(s.maker && { by: says!.by }) }]);
    }
    await look([...short.keys()], (name, hit) => { for (const { of, by } of short.get(name) ?? []) { const fits = by ? hit.filter((r) => r[2] && sameMaker(by, r[2])) : hit; if (fits.length) out.set(of, fits); } });
  }
  return sortOut(rows, fit, out, years, told);
}
