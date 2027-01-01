"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CaretLeft, Plus } from "@phosphor-icons/react";
import { mergeCategory, newCategory, saveCategory } from "@/app/admin/actions";
import type { AdminCategory, Detail, Option } from "@/lib/admin-types";
import { category, countWord } from "@/lib/categories";
import { detailLabel } from "@/lib/facts";
import { CategoryTile } from "@/components/icon";
import { LookPicks } from "@/components/look-picks";
import { useAct } from "@/components/admin/shell";
import { SaveBar } from "@/components/admin/save-bar";
import { Card, check, Field, inputClass, primary, secondary } from "@/components/admin/ui";


export function ThemePicks({ themes, on, set }: { themes: Option[]; on: string[]; set: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-5">
      {themes.map((t) => (
        <label key={t.key} className="flex min-h-11 items-center gap-2.5">
          <input type="checkbox" className={check} checked={on.includes(t.key)}
            onChange={(e) => set(e.target.checked ? [...on, t.key] : on.filter((x) => x !== t.key))} />{t.name}
        </label>
      ))}
    </div>
  );
}

export function NewCategory() {
  const { act, pending } = useAct();
  const router = useRouter();
  const [name, setName] = useState("");
  const [place, setPlace] = useState(true);
  return (
    <Card className="mb-5 p-4">
      <form className="flex flex-wrap items-end gap-x-5 gap-y-3" onSubmit={(e) => {
        e.preventDefault();
        act(async () => { const r = await newCategory(name, place); if (r.ok && r.edit) router.push(`/admin/categories/${r.edit}`); return r; }, "Category made", { noUndo: true });
      }}>
        <div className="min-w-0 flex-[1_1_220px]"><Field label="New category"><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hike" className={inputClass} /></Field></div>
        <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className={check} checked={place} onChange={(e) => setPlace(e.target.checked)} />These are places on a map</label>
        <button type="submit" disabled={pending || !name.trim()} className={primary}><Plus size={18} weight="bold" aria-hidden />Add</button>
      </form>
    </Card>
  );
}

/** What each field is called in the bar with what isn't saved yet. */
const CALLED: Record<string, string> = {
  name: "Name", plural: "More than one", heading: "Name as a category", used_for: "What it is for", counted: "Word beside a count", words: "Found in search by", logged: "Word for done", wishlisted: "Word for later",
  repeatable: "More than once", shown_under: "Shown under", themes: "Themes", icon: "Icon", hue: "Colour",
};

export function CategoryEditor({ cat, all, themes, details }: {
  cat: AdminCategory; all: AdminCategory[]; themes: Option[]; details: { key: string; label: string }[];
}) {
  const { act, pending } = useAct();
  const router = useRouter();
  const f = cat.fields, look = category(cat.key);
  const start = {
    name: f.name, plural: f.plural ?? "", heading: f.heading ?? "", used_for: f.used_for, counted: f.counted ?? countWord(cat.key), words: f.words ?? "", logged: f.logged, wishlisted: f.wishlisted, repeatable: f.repeatable,
    shown_under: f.shown_under ?? "", themes: f.themes, icon: f.icon ?? look.icon as string, hue: f.hue ?? look.hue as string,
  };
  const startSaid = Object.fromEntries(Object.entries(f.answers).map(([k, a]) => [k, a.join("\n")]));
  const [v, setV] = useState(start);
  const [rows, setRows] = useState<Detail[]>(f.details);
  const [said, setSaid] = useState<Record<string, string>>(startSaid);
  const same = (a: unknown, b: unknown) => (typeof a === "string" && typeof b === "string" ? a.trim() === b.trim() : JSON.stringify(a) === JSON.stringify(b));
  const changes = [
    ...(Object.keys(start) as (keyof typeof start)[]).filter((k) => !same(v[k], start[k])).map((k) => CALLED[k]),
    ...(same(rows.map((d) => ({ ...d, label: d.label?.trim() || null })), f.details.map((d) => ({ ...d, label: d.label?.trim() || null }))) ? [] : ["Log details"]), ...(same(said, startSaid) ? [] : ["Set answers"]),
  ];
  const [into, setInto] = useState("");
  const [sure, setSure] = useState(false);
  const text = (k: "name" | "plural" | "heading" | "used_for" | "counted" | "words" | "logged" | "wishlisted" | "shown_under") => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const label = (k: string) => details.find((d) => d.key === k)?.label ?? k;
  const target = all.find((c) => c.key === into);
  const free = details.filter((d) => !rows.some((r) => r.key === d.key));
  const hasUnder = all.some((c) => c.fields.shown_under === cat.key);

  /** First ones stay above the ones behind a button, as the log form draws them. */
  const order = (list: Detail[]) => [...list.filter((d) => d.place === "first"), ...list.filter((d) => d.place === "button")];
  const place = (key: string, to: string) => setRows((old) => {
    const rest = old.filter((d) => d.key !== key), was = old.find((d) => d.key === key);
    if (to === "off") return rest;
    return order([...rest, { key, label: null, options: null, ...was, place: to as Detail["place"] }]);
  });
  const move = (i: number, by: number) => setRows((old) => {
    const next = [...old];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });

  return (
    <>
      <Link href="/admin/categories" className={secondary}><CaretLeft size={16} aria-hidden />Categories</Link>
      <div className="mb-5 mt-4 flex items-center gap-3">
        <CategoryTile categoryKey={cat.key} size={52} />
        <div className="min-w-0">
          <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">{f.heading ?? f.name}</h1>
          <p className="text-[15px] text-mut">{cat.things.toLocaleString("en")} {cat.things === 1 ? "thing" : "things"}, {cat.lists} {cat.lists === 1 ? "list" : "lists"}</p>
        </div>
      </div>
      <form id="category" className="grid items-start gap-5 desk:grid-cols-2" onSubmit={(e) => {
        e.preventDefault();
        act(() => saveCategory(cat.key, {
          name: v.name.trim(), plural: v.plural.trim() || null, heading: v.heading.trim() || null, used_for: v.used_for, words: v.words.trim() || null, logged: v.logged.trim(), wishlisted: v.wishlisted.trim(), repeatable: v.repeatable,
          shown_under: v.shown_under || null, themes: v.themes, details: rows.map((d) => ({ ...d, label: d.label?.trim() || null })),
          answers: Object.fromEntries(Object.entries(said).map(([k, t]) => [k, t.split("\n").map((a) => a.trim()).filter(Boolean)])),
          // Left alone, the app's own icon and colour stay in charge.
          ...(v.counted.trim() !== countWord(cat.key) ? { counted: v.counted.trim() || null } : {}),
          ...(v.icon !== look.icon ? { icon: v.icon } : {}), ...(v.hue !== look.hue ? { hue: v.hue } : {}),
        }), "Saved");
      }}>
        <Card className="grid gap-4 p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><input required maxLength={60} value={v.name} onChange={text("name")} className={inputClass} /></Field>
            <Field label="More than one"><input maxLength={60} value={v.plural} onChange={text("plural")} placeholder="things" className={inputClass} /></Field>
            <Field label="Word for done"><input required maxLength={30} value={v.logged} onChange={text("logged")} className={inputClass} /></Field>
            <Field label="Word for later"><input required maxLength={30} value={v.wishlisted} onChange={text("wishlisted")} className={inputClass} /></Field>
            <Field label="Word beside a count"><input maxLength={20} value={v.counted} onChange={text("counted")} placeholder="visited" className={inputClass} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Its name as a category"><input maxLength={60} value={v.heading} onChange={text("heading")} placeholder={v.plural || "Golf"} className={inputClass} /></Field>
            <Field label="What it is for">
              <select value={v.used_for} onChange={text("used_for")} className={inputClass}>
                <option value="both">Things, and lists of them</option>
                <option value="things">Only things, never a category</option>
                {(cat.things === 0 || v.used_for === "lists") && <option value="lists">Only lists, such as Rugby</option>}
              </select>
            </Field>
          </div>
          <Field label="Found in search by, with commas"><textarea rows={2} maxLength={300} value={v.words} onChange={text("words")} placeholder="movies, cinema" className={`${inputClass} py-2.5`} /></Field>
          {!hasUnder && (
            <Field label="Shown under">
              <select value={v.shown_under} onChange={text("shown_under")} className={inputClass}>
                <option value="">Nothing, it stands on its own</option>
                {all.filter((c) => c.key !== cat.key && !c.fields.shown_under).map((c) => <option key={c.key} value={c.key}>{c.fields.heading ?? c.fields.name}</option>)}
              </select>
            </Field>
          )}
          {!v.shown_under && (
            <fieldset><legend className="text-sm font-medium text-mut">Themes</legend>
              <ThemePicks themes={themes} on={v.themes} set={(t) => setV((o) => ({ ...o, themes: t }))} /></fieldset>
          )}
          <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className={check} checked={v.repeatable} onChange={(e) => setV({ ...v, repeatable: e.target.checked })} />People can log one more than once</label>
          <LookPicks icon={v.icon} hue={v.hue} onChange={(l) => setV({ ...v, ...l })} />
        </Card>
        <div className="grid gap-5">
          <Card className="overflow-hidden">
            <h2 className="px-4 pb-1 pt-4 font-medium">Log details</h2>
            <p className="px-4 pb-3 text-sm text-mut">What a log asks. The date and the switch for private are always there.</p>
            <ul>
              {rows.map((d, i) => (
                <li key={d.key} className="flex flex-wrap items-center gap-2 border-t border-line py-2 pl-4 pr-2">
                  <input aria-label={`Label for ${label(d.key)}`} maxLength={40} value={d.label ?? ""} placeholder={label(d.key)}
                    onChange={(e) => setRows(rows.map((x) => (x.key === d.key ? { ...x, label: e.target.value } : x)))} className={`${inputClass} min-w-0 basis-full sm:flex-[1_1_120px]`} />
                  <Where of={label(d.key)} value={d.place} set={(to) => place(d.key, to)} always={d.key === "date" || d.key === "visibility" || d.key === "status"} />
                  <span className="flex">
                    <button type="button" aria-label={`${label(d.key)} up`} disabled={i === 0 || rows[i - 1].place !== d.place} onClick={() => move(i, -1)}
                      className="inline-flex size-11 items-center justify-center rounded-tile text-mut hover:bg-segb disabled:opacity-30"><ArrowUp size={18} /></button>
                    <button type="button" aria-label={`${label(d.key)} down`} disabled={i === rows.length - 1 || rows[i + 1].place !== d.place} onClick={() => move(i, 1)}
                      className="inline-flex size-11 items-center justify-center rounded-tile text-mut hover:bg-segb disabled:opacity-30"><ArrowDown size={18} /></button>
                  </span>
                </li>
              ))}
            </ul>
            {free.length > 0 && <div className="border-t border-line p-4">
              <select aria-label="Add a detail" value="" onChange={(e) => place(e.target.value, "button")} className={inputClass}>
                <option value="">Add a detail</option>{free.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select></div>}
          </Card>
          {Object.keys(said).length > 0 && (
            <Card className="grid gap-4 p-4">
              <div><h2 className="font-medium">Set answers</h2><p className="text-sm text-mut">What people pick from, one per line. &ldquo;Both&rdquo; stands for all the others. Things keep the answer they have.</p></div>
              {Object.entries(said).map(([k, t]) => <Field key={k} label={detailLabel(`a.${k}`, cat.key)}><textarea rows={Math.min(10, t.split("\n").length + 1)} value={t} onChange={(e) => setSaid({ ...said, [k]: e.target.value })} className={`${inputClass} py-2.5`} /></Field>)}
            </Card>
          )}
        </div>
      </form>
      {!cat.fixed && (
        <Card className="mt-5 p-4">
          <h2 className="font-medium">Merge into another category</h2>
          <p className="mb-3 text-sm text-mut">Its things and lists move along, and all logs stay. This category then disappears.</p>
          <div className="flex flex-wrap gap-3">
            <select aria-label="Merge into" value={into} onChange={(e) => { setInto(e.target.value); setSure(false); }} className={`${inputClass} flex-[1_1_220px]`}>
              <option value="">Pick a category</option>
              {all.filter((c) => c.key !== cat.key && (!c.fixed || c.key === "city")).map((c) => <option key={c.key} value={c.key}>{c.fields.name}</option>)}
            </select>
            <button type="button" disabled={pending || !target} className={secondary} onClick={() => {
              if (!sure) return setSure(true);
              act(async () => { const r = await mergeCategory(cat.key, into); if (r.ok) router.push(`/admin/categories/${into}`); return r; }, `${f.name} is now ${target?.fields.name}`);
            }}>{sure && target ? `Yes, move ${cat.things === 1 ? "1 thing" : `${cat.things.toLocaleString("en")} things`} to ${target.fields.name}` : "Merge"}</button>
          </div>
        </Card>
      )}
      <SaveBar form="category" changes={[...new Set(changes)]} back={() => { setV(start); setRows(f.details); setSaid(startSaid); }} />
    </>
  );
}

function Where({ of, value, set, always }: { of: string; value: string; set: (v: string) => void; always?: boolean }) {
  return (
    <select aria-label={`Where ${of} is asked`} value={value} onChange={(e) => set(e.target.value)} className={`${inputClass} !w-auto`}>
      <option value="first">Asked first</option>
      <option value="button">Behind a button</option>
      {!always && <option value="off">Not asked</option>}
    </select>
  );
}
