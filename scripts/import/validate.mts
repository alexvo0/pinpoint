import type { Bundle } from "./types.mts";

/** Problems that must stop a load. An empty array means the bundle is safe to load. */
export function validateBundle(bundle: Bundle): string[] {
  const problems: string[] = [];
  const { min, max } = bundle.expected;
  const count = bundle.entities.length;
  if (count < min || count > max) {
    problems.push(`${count} entities, expected between ${min} and ${max}`);
  }

  const seen = new Set<string>();
  for (const e of bundle.entities) {
    const key = e.importKey ?? e.qid ?? "";
    const label = `${e.name || "(no name)"} [${key}]`;
    if (e.qid !== null && !/^Q\d+$/.test(e.qid)) problems.push(`${label}: not a Wikidata id`);
    if (!key) problems.push(`${label}: no key`);
    if (seen.has(key)) problems.push(`${label}: listed twice`);
    seen.add(key);

    if (!e.name.trim() || /^Q\d+$/.test(e.name)) problems.push(`${label}: no usable name`);
    if (e.countries.length === 0 && !bundle.keepWithoutCountry) problems.push(`${label}: no country`);
    for (const code of e.countries) {
      if (!/^[A-Z]{2}$/.test(code)) problems.push(`${label}: bad country code "${code}"`);
    }

    if ((e.lat === null) !== (e.lng === null)) problems.push(`${label}: only one coordinate`);
    if (e.lat !== null && e.lng !== null) {
      if (!(Math.abs(e.lat) <= 90 && Math.abs(e.lng) <= 180)) {
        problems.push(`${label}: coordinates out of range`);
      }
      if (e.lat === 0 && e.lng === 0) problems.push(`${label}: coordinates are 0,0`);
    }
  }
  return problems;
}
