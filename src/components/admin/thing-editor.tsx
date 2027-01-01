"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowCounterClockwise, ArrowSquareOut, CaretLeft, Lock, Prohibit, Trash } from "@phosphor-icons/react";
import { applySourceValue, mergeThings, removeThing, saveEntity, undoEdit } from "@/app/admin/actions";
import type { ThingChoices } from "@/lib/admin";
import type { AdminEntity, Option, Ref } from "@/lib/admin-types";
import { CAN_CLOSE, factFields, factValue, FIXED_CATEGORIES, parsePlace, placeText, type Fields, type FieldValue } from "@/lib/facts";
import { answersFor, answerText, answerValue, type SetAnswers } from "@/lib/answers";
import { AnswerPick } from "@/components/answer-pick";
import { category } from "@/lib/categories";
import { withoutSports } from "@/lib/venues";
import { CountryPick } from "@/components/country-pick";
import { CategoryTile } from "@/components/icon";
import { ThingAnswers } from "@/components/admin/choices";
import { PhotoCard } from "@/components/admin/photo-pick";
import { SpotField } from "@/components/admin/spot-pick";
import { ThingPicker } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { SaveBar } from "@/components/admin/save-bar";
import { Card, Field, inputClass, Pill, primary, secondary } from "@/components/admin/ui";

const SOURCE: Record<string, string> = {
  pinpoint: "Made in the back-end", wikidata: "Wikidata", curated: "A hand-picked list", unesco: "UNESCO", f1db: "F1DB", iso3166: "ISO country list", overture: "Overture Maps",
};
const list = (v: FieldValue | undefined) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const show = (v: FieldValue | undefined, countries: Option[]): string =>
  v == null ? "empty" : Array.isArray(v)
    ? typeof v[0] === "number" ? placeText(v) : list(v).map((x) => countries.find((c) => c.key === x)?.name ?? x).join(", ") || "empty"
    : String(v);

const CALLED = { name: "Name", category: "Category", aliases: "Other names", countries: "Countries", place: "Place", cities: "City", summary: "A line about it" };

export function ThingEditor({ thing, uses, details, countries, categories, set }: { set: SetAnswers; thing: AdminEntity; /** What happens there, for a venue. */ uses: string[]; details: ThingChoices[]; countries: Option[]; categories: Option[] }) {
  const { act, pending } = useAct();
  const router = useRouter();
  const facts = factFields(thing.type, thing.fields, withoutSports(uses) ? ["clubs"] : []).filter((x) => x.kind !== "hand");
  const picks = (key: string) => answersFor(set, thing.type, key), now = (key: string) => answerText(thing.fields[key], picks(key));
  const start = {
    name: String(thing.fields.name ?? ""), aliases: list(thing.fields.aliases).join("\n"), place: placeText(thing.fields.place),
    summary: String(thing.fields.summary ?? ""), category: thing.type,
  };
  const [v, setV] = useState(start);
  const [cc, setCc] = useState(list(thing.fields.countries));
  const wasCities = list(thing.fields.cities);
  const [cities, setCities] = useState(wasCities);
  const startFacts = Object.fromEntries(facts.map((x) => [x.key, now(x.key)]));
  const [f, setF] = useState<Record<string, string>>(startFacts);
  const [twin, setTwin] = useState<Ref | null>(null);
  const place = parsePlace(v.place);
  const title = String(thing.fields.name);
  const gone = thing.status === "merged" || thing.status === "retired";
  const [sure, setSure] = useState(false);

  /** Only what you changed goes along, so an edit never locks a field you left alone. */
  const changed = (): Fields => {
    const out: Fields = {};
    if (v.name !== start.name) out.name = v.name.trim();
    if (v.category !== start.category) out.category = v.category;
    if (v.summary !== start.summary) out.summary = v.summary.trim() || null;
    if (v.aliases !== start.aliases) out.aliases = v.aliases.split("\n").map((s) => s.trim()).filter(Boolean);
    if (v.place !== start.place && place !== undefined) out.place = place ?? [null, null];
    if ([...cc].sort().join() !== [...list(thing.fields.countries)].sort().join()) out.countries = cc;
    // The question about the city is only there while the place is another one.
    if (out.place && [...cities].sort().join() !== [...wasCities].sort().join()) out.cities = cities;
    for (const x of facts) {
      const answers = picks(x.key), next = answers ? answerValue(f[x.key], answers) : factValue(x.kind, f[x.key]);
      if (f[x.key] !== now(x.key) && next !== undefined) out[x.key] = next;
    }
    return out;
  };
  const badNumber = facts.some((x) => factValue(x.kind, f[x.key]) === undefined);

  // By name, in the bar with what isn't saved yet: also what can't be saved as it stands.
  const edits = Object.keys(changed());
  const changes = [
    ...(["name", "category", "aliases", "countries", "place", "cities", "summary"] as const).filter((k) => edits.includes(k) || (k === "place" && v.place !== start.place)).map((k) => CALLED[k]),
    ...facts.filter((x) => f[x.key].trim() !== startFacts[x.key].trim()).map((x) => x.label),
  ];

  const kept = (key: string) => key in thing.overrides && (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-tk">
      <Lock size={15} aria-hidden />{key === "cities" ? `City changed by you${wasCities.length ? `: ${wasCities.map((c) => thing.cities[c] ?? c).join(", ")}` : ""}.` : "Changed by you."} The source says: {key === "cities" ? list(thing.overrides.cities).map((c) => thing.cities[c] ?? c).join(", ") || "no city" : show(thing.overrides[key], countries)}
      <button type="button" disabled={pending} className="min-h-8 font-medium underline" onClick={() => act(() => applySourceValue(thing.id, key), "Back to the source")}>Use that</button>
    </p>
  );

  return (
    <>
      <Link href="/admin/things" className={secondary}><CaretLeft size={16} aria-hidden />Things</Link>
      <div className="mb-5 mt-4 flex flex-wrap items-center gap-3">
        <CategoryTile categoryKey={thing.type} size={52} />
        <div className="min-w-0 flex-[1_1_220px]">
          <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">{title}</h1>
          <p className="text-[15px] text-mut">{category(thing.type).label}, {thing.logs === 1 ? "1 log" : `${thing.logs} logs`}</p>
        </div>
        {thing.status === "draft" && <Pill tone="amber">Draft</Pill>}
        {thing.status === "unchecked" && <Pill tone="amber">Not checked yet</Pill>}
        {thing.status === "retired" && <Pill tone="grey">Removed</Pill>}
        {(thing.status === "active" || thing.status === "unchecked") && <Link href={`/e/${thing.id}`} className={secondary}><ArrowSquareOut size={18} aria-hidden />Open in the app</Link>}
      </div>
      {thing.merged_into && <Card className="mb-5 p-4">This was merged into <Link className="font-medium underline" href={`/admin/things/${thing.merged_into}`}>another one</Link>.</Card>}
      {thing.status === "retired" && (
        <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
          <p className="min-w-0 flex-[1_1_220px]">You removed this. It is on no list of ours, and nobody finds it by searching.</p>
          {thing.removed_by && <button type="button" disabled={pending} className={secondary} onClick={() => act(() => undoEdit(thing.removed_by), `${title} is back`, { noUndo: true })}><ArrowCounterClockwise size={18} aria-hidden />Put it back</button>}
        </Card>
      )}
      <div className="grid items-start gap-5 desk:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-4">
          <form id="thing" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act(() => saveEntity(thing.id, changed()), "Saved"); }}>
            <div><Field label="Name"><input required maxLength={200} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={inputClass} /></Field>{kept("name")}</div>
            {!FIXED_CATEGORIES.includes(thing.type) && (
              <Field label="Category">
                <select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} className={inputClass}>
                  {categories.filter((c) => !FIXED_CATEGORIES.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                </select>
              </Field>
            )}
            <div><Field label="Other names, one per line"><textarea rows={Math.min(6, Math.max(2, v.aliases.split("\n").length))} value={v.aliases} onChange={(e) => setV({ ...v, aliases: e.target.value })} className={`${inputClass} py-2.5`} /></Field>{kept("aliases")}</div>
            {thing.type !== "country" && thing.type !== "continent" && !thing.parts && (
              <div>
                <CountryPick label="Countries" countries={countries} value={cc} onChange={setCc} />
                {kept("countries")}
              </div>
            )}
            <div>
              <SpotField name={title} value={place ?? null} was={parsePlace(start.place) ?? null} countries={countries} inCountries={thing.parts ? [] : cc}
                change={(p) => { setV({ ...v, place: p ? placeText(p.map((n) => Math.round(n * 1e5) / 1e5)) : "" }); setCities(wasCities); }} setCountries={setCc} wasCities={wasCities} cities={cities} setCities={setCities} />
              {kept("place")}
              {kept("cities")}
            </div>
            {facts.length > 0 && (
              <div className="grid items-start gap-4 sm:grid-cols-2">
                {facts.map((x) => (
                  <div key={x.key}>{picks(x.key) ? <AnswerPick label={x.label} answers={picks(x.key)!} value={f[x.key]} onChange={(v) => setF((o) => ({ ...o, [x.key]: v }))} /> : <Field label={x.kind === "list" ? `${x.label}, with commas` : x.label}><input inputMode={x.kind === "number" ? "decimal" : "text"} value={f[x.key]} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} className={inputClass} /></Field>}{kept(x.key)}</div>
                ))}
              </div>
            )}
            <Field label="A line about it"><textarea rows={2} value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} className={`${inputClass} py-2.5`} /></Field>
          </form>
        </Card>
        <div className="grid gap-5">
          <PhotoCard id={thing.id} name={title} photo={thing.photo} />
          <Card className="overflow-hidden">
            <h2 className="px-4 pb-1 pt-4 text-sm font-medium text-mut">On these lists</h2>
            <ul>{thing.lists.map((l) => <li key={l.id}><Link href={`/admin/lists/${l.id}`} className="flex min-h-14 items-center gap-3 px-4 hover:bg-bg"><CategoryTile categoryKey={l.type} size={32} /><span className="font-medium">{l.name}</span></Link></li>)}
              {!thing.lists.length && <li className="px-4 pb-4 pt-1">None</li>}</ul>
          </Card>
          {!gone && <ThingAnswers id={thing.id} name={title} type={thing.type} details={details} />}
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-medium text-mut">Comes from</h2>
            {thing.source_ref && /^https:\/\//.test(thing.source_ref) ? <a className="underline" target="_blank" rel="noreferrer" href={thing.source_ref}>{SOURCE[thing.source] ?? thing.source}</a> : <p>{SOURCE[thing.source] ?? thing.source}</p>}
          </Card>
          {!gone && (
            <Card className="p-4">
              <h2 className="mb-2 font-medium">On here twice?</h2>
              <ThingPicker label="Find the other one" type={thing.type} not={thing.id} onPick={setTwin} />
              {twin && (
                <div className="mt-3 grid gap-2">
                  <p>{title} goes into <b className="font-semibold">{twin.name}</b>{twin.country ? ` (${twin.country})` : ""}. Logs and lists move along.</p>
                  <button type="button" disabled={pending} className={primary} onClick={() => act(async () => {
                    const r = await mergeThings(thing.id, twin.id);
                    if (r.ok) router.push(`/admin/things/${twin.id}`);
                    return r;
                  }, "Merged")}>Merge into {twin.name}</button>
                </div>
              )}
            </Card>
          )}
          {!gone && thing.status !== "draft" && (CAN_CLOSE.includes(thing.type) || !(FIXED_CATEGORIES.includes(thing.type) || thing.inside)) && (
            <Card className="p-4">
              <h2 className="mb-3 font-medium">Not there any more?</h2>
              <div className="grid gap-4">
                {CAN_CLOSE.includes(thing.type) && !thing.fields["a.closed"] && (
                  <div>
                    <button type="button" disabled={pending} className={secondary} onClick={() => act(() => saveEntity(thing.id, { "a.closed": "yes" }), `${title} is marked as closed`)}><Prohibit size={18} aria-hidden />It has closed</button>
                    <p className="mt-1.5 text-sm text-mut">Stays on its lists and says so. Who has been there can still tick it.</p>
                  </div>
                )}
                {!FIXED_CATEGORIES.includes(thing.type) && !thing.inside && (
                  <div>
                    {!sure ? <button type="button" disabled={pending} className={secondary} onClick={() => setSure(true)}><Trash size={18} aria-hidden />Remove it</button> : (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={pending} className={primary} onClick={() => act(() => removeThing(thing.id), `${title} is removed`, { then: () => setSure(false) })}>Yes, remove it</button>
                        <button type="button" className={secondary} onClick={() => setSure(false)}>Keep it</button>
                      </div>
                    )}
                    <p className="mt-1.5 text-sm text-mut">{thing.logs > 0
                      ? <><b className="font-semibold text-ink">{thing.logs === 1 ? "Logged once." : `Logged ${thing.logs} times.`}</b> Goes off our lists and out of search, but stays in the diary of who logged it.</>
                      : "For what never existed or doesn’t belong here. Goes off our lists and out of search."}</p>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
      <SaveBar form="thing" changes={changes} back={() => { setV(start); setCc(list(thing.fields.countries)); setCities(wasCities); setF(startFacts); }}
        why={gone ? "This one is gone, so it can’t change" : place === undefined ? "The place isn’t right" : badNumber ? `${facts.find((x) => factValue(x.kind, f[x.key]) === undefined)?.label} should be a number` : null} />
    </>
  );
}
