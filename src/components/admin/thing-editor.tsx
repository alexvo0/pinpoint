"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowSquareOut, CaretLeft, Lock, X } from "@phosphor-icons/react";
import { applySourceValue, mergeThings, saveEntity } from "@/app/admin/actions";
import { factFields, parsePlace, placeText, type AdminEntity, type Fields, type FieldValue, type Option, type Ref } from "@/lib/admin-types";
import { category } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { ThingPicker } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { Card, Field, inputClass, Pill, primary, secondary } from "@/components/admin/ui";

const SOURCE: Record<string, string> = {
  pinpoint: "Made in the back-end", wikidata: "Wikidata", curated: "A hand-picked list", unesco: "UNESCO", f1db: "F1DB", iso3166: "ISO country list",
};
const list = (v: FieldValue | undefined) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const show = (v: FieldValue | undefined, countries: Option[]): string =>
  v == null ? "empty" : Array.isArray(v)
    ? typeof v[0] === "number" ? placeText(v) : list(v).map((x) => countries.find((c) => c.key === x)?.name ?? x).join(", ") || "empty"
    : String(v);

/** The app relies on these, so things in them keep their category (the database refuses it too). */
const FIXED = ["continent", "country", "territory", "whs", "whs_component"];

export function ThingEditor({ thing, countries, categories }: { thing: AdminEntity; countries: Option[]; categories: Option[] }) {
  const { act, pending } = useAct();
  const router = useRouter();
  const facts = factFields(thing.type, thing.fields);
  const start = {
    name: String(thing.fields.name ?? ""), aliases: list(thing.fields.aliases).join("\n"), place: placeText(thing.fields.place),
    summary: String(thing.fields.summary ?? ""), category: thing.type,
  };
  const [v, setV] = useState(start);
  const [cc, setCc] = useState(list(thing.fields.countries));
  const [f, setF] = useState<Record<string, string>>(Object.fromEntries(facts.map((x) => [x.key, thing.fields[x.key] == null ? "" : String(thing.fields[x.key])])));
  const [twin, setTwin] = useState<Ref | null>(null);
  const place = parsePlace(v.place);
  const title = String(thing.fields.name);

  /** Only what you changed goes along, so an edit never locks a field you left alone. */
  const changed = (): Fields => {
    const out: Fields = {};
    if (v.name !== start.name) out.name = v.name.trim();
    if (v.category !== start.category) out.category = v.category;
    if (v.summary !== start.summary) out.summary = v.summary.trim() || null;
    if (v.aliases !== start.aliases) out.aliases = v.aliases.split("\n").map((s) => s.trim()).filter(Boolean);
    if (v.place !== start.place && place !== undefined) out.place = place ?? [null, null];
    if ([...cc].sort().join() !== [...list(thing.fields.countries)].sort().join()) out.countries = cc;
    for (const x of facts) {
      const was = thing.fields[x.key] == null ? "" : String(thing.fields[x.key]);
      if (f[x.key] !== was) out[x.key] = f[x.key].trim() === "" ? null : x.number ? Number(f[x.key].replace(",", ".")) : f[x.key].trim();
    }
    return out;
  };
  const badNumber = facts.some((x) => x.number && f[x.key].trim() !== "" && !Number.isFinite(Number(f[x.key].replace(",", "."))));

  const kept = (key: string) => key in thing.overrides && (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-tk">
      <Lock size={15} aria-hidden />Changed by you. The source says: {show(thing.overrides[key], countries)}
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
        {thing.status === "active" && <Link href={`/e/${thing.id}`} className={secondary}><ArrowSquareOut size={18} aria-hidden />Open in the app</Link>}
      </div>
      {thing.merged_into && <Card className="mb-5 p-4">This was merged into <Link className="font-medium underline" href={`/admin/things/${thing.merged_into}`}>another one</Link>.</Card>}
      <div className="grid items-start gap-5 desk:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-4">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act(() => saveEntity(thing.id, changed()), "Saved"); }}>
            <div><Field label="Name"><input required maxLength={200} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={inputClass} /></Field>{kept("name")}</div>
            {!FIXED.includes(thing.type) && (
              <Field label="Category">
                <select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} className={inputClass}>
                  {categories.filter((c) => !FIXED.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                </select>
              </Field>
            )}
            <div><Field label="Other names, one per line"><textarea rows={Math.min(6, Math.max(2, v.aliases.split("\n").length))} value={v.aliases} onChange={(e) => setV({ ...v, aliases: e.target.value })} className={`${inputClass} py-2.5`} /></Field>{kept("aliases")}</div>
            {thing.type !== "country" && thing.type !== "continent" && !thing.parts && (
              <div>
                <Field label="Countries">
                  <select value="" onChange={(e) => setCc([...new Set([...cc, e.target.value])])} className={inputClass}>
                    <option value="" disabled>Add a country</option>
                    {countries.filter((c) => !cc.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                  </select>
                </Field>
                <div className="mt-2 flex flex-wrap gap-2">
                  {cc.map((k) => (
                    <span key={k} className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-segb pl-3 text-[15px]">
                      {countries.find((c) => c.key === k)?.name ?? k}
                      <button type="button" aria-label={`Take ${countries.find((c) => c.key === k)?.name ?? k} off`} className="inline-flex size-10 items-center justify-center" onClick={() => setCc(cc.filter((x) => x !== k))}><X size={15} /></button>
                    </span>
                  ))}
                </div>
                {kept("countries")}
              </div>
            )}
            <div>
              <Field label="Place: latitude, longitude"><input value={v.place} onChange={(e) => setV({ ...v, place: e.target.value })} inputMode="text" aria-invalid={place === undefined} className={inputClass} /></Field>
              {place === undefined && <p className="mt-1.5 text-sm text-[var(--motor-deep)]">Two numbers, like 45.055, 6.03</p>}
              {place && <a className="mt-1 inline-flex min-h-8 items-center text-sm underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${place[0]}&mlon=${place[1]}#map=14/${place[0]}/${place[1]}`}>See it on the map</a>}
              {kept("place")}
            </div>
            {facts.length > 0 && (
              <div className="grid items-start gap-4 sm:grid-cols-2">
                {facts.map((x) => (
                  <div key={x.key}><Field label={x.label}><input inputMode={x.number ? "decimal" : "text"} value={f[x.key]} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} className={inputClass} /></Field>{kept(x.key)}</div>
                ))}
              </div>
            )}
            <Field label="A line about it"><textarea rows={2} value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} className={`${inputClass} py-2.5`} /></Field>
            {badNumber && <p className="text-sm text-[var(--motor-deep)]">One of the facts should be a number.</p>}
            <button type="submit" disabled={pending || place === undefined || badNumber || thing.status === "merged"} className={`${primary} justify-self-start`}>Save</button>
          </form>
        </Card>
        <div className="grid gap-5">
          <Card className="overflow-hidden">
            <h2 className="px-4 pb-1 pt-4 text-sm font-medium text-mut">On these lists</h2>
            <ul>{thing.lists.map((l) => <li key={l.id}><Link href={`/admin/lists/${l.id}`} className="flex min-h-14 items-center gap-3 px-4 hover:bg-bg"><CategoryTile categoryKey={l.type} size={32} /><span className="font-medium">{l.name}</span></Link></li>)}
              {!thing.lists.length && <li className="px-4 pb-4 pt-1">None</li>}</ul>
          </Card>
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-medium text-mut">Comes from</h2>
            {thing.source_ref && /^https:\/\//.test(thing.source_ref) ? <a className="underline" target="_blank" rel="noreferrer" href={thing.source_ref}>{SOURCE[thing.source] ?? thing.source}</a> : <p>{SOURCE[thing.source] ?? thing.source}</p>}
          </Card>
          {thing.status !== "merged" && (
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
        </div>
      </div>
    </>
  );
}
