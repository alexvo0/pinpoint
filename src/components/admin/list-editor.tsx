"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowCounterClockwise, ArrowSquareOut, CaretLeft, Trash, X } from "@phosphor-icons/react";
import {
  addToList, deleteDraft, moveOnList, removeFromList, reviewList, saveList, saveOrganisation, setLive, setOrgApproval,
} from "@/app/admin/actions";
import type { AdminList, Item, Option } from "@/lib/admin-types";
import type { Fields } from "@/lib/facts";
import { category, countWord } from "@/lib/categories";
import { TICK_WORDS } from "@/lib/ways";
import { TOTAL_UP_TO } from "@/lib/total";
import { APP_NAME } from "@/lib/site";
import { CategoryTile } from "@/components/icon";
import { NameMatch } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { ThemePicks } from "@/components/admin/category-editor";
import { PlacePick, type Place } from "@/components/admin/content-check";
import { Card, Field, inputClass, ListState, Pill, primary, secondary } from "@/components/admin/ui";

export function ListHead({ list }: { list: AdminList }) {
  const { act, pending } = useAct();
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const mine = !list.owner;
  return (
    <>
      <Link href="/admin/lists" className={secondary}><CaretLeft size={16} aria-hidden />Lists</Link>
      <div className="mb-5 mt-4 flex flex-wrap items-center gap-3">
        <CategoryTile categoryKey={list.under ?? list.type} size={52} />
        <div className="min-w-0 flex-[1_1_220px]">
          <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">{list.name}</h1>
          <p className="text-[15px] text-mut">{list.things.toLocaleString("en")} things{list.names ? `, ${list.names.toLocaleString("en")} to search` : ""}, by {list.owner ?? APP_NAME}</p>
        </div>
        <ListState live={list.live} review={list.review} />
        {list.live && <Link href={`/l/${list.slug}`} className={secondary}><ArrowSquareOut size={18} aria-hidden />Open in the app</Link>}
        {mine && !list.live && !list.imported && (sure ? (
          <button type="button" disabled={pending} className={`${secondary} text-[var(--motor-deep)]`}
            onClick={() => act(async () => { const r = await deleteDraft(list.id); if (r.ok) router.push("/admin/lists"); return r; }, "Draft deleted", { noUndo: true })}>Delete for good</button>
        ) : <button type="button" className={secondary} onClick={() => setSure(true)}><Trash size={18} aria-hidden />Delete draft</button>)}
        {mine && (list.live
          ? <button type="button" disabled={pending} className={secondary} onClick={() => act(() => setLive(list.id, false), "Offline. People keep their logs")}>Take offline</button>
          : <button type="button" disabled={pending || !list.things} className={primary} onClick={() => act(() => setLive(list.id, true), "Live")}>Put live</button>)}
        {list.review === "unchecked" && (
          <button type="button" disabled={pending} className={primary} onClick={() => act(() => reviewList(list.id, true), "Marked as checked")}>Mark as checked</button>)}
        {(!mine || list.maker_org_id) && list.review !== "approved" && (
          <button type="button" disabled={pending} className={primary} onClick={() => act(() => reviewList(list.id, true), "Approved")}>Approve list</button>)}
        {(!mine || list.maker_org_id) && list.review === "approved" && (
          <button type="button" disabled={pending} className={secondary} onClick={() => act(() => reviewList(list.id, false), "Approval taken away")}>Take approval away</button>)}
      </div>
    </>
  );
}

export function ListRows({ list, filter, offset, tools }: { list: AdminList; filter: string; offset: number; tools: React.ReactNode }) {
  const { act, pending } = useAct();
  const [text, setText] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const ordered = list.ranked && filter === "all";
  return (
    <Card className="overflow-hidden">
      <div className="p-4">
        <Field label="Add things: one name, or paste many, one per line">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={text.includes("\n") ? 6 : 1} className={`${inputClass} py-2.5`} />
        </Field>
        {text.trim() && list.type && (
          <div className="mt-2 overflow-hidden rounded-card border border-cl">
            <NameMatch text={text} type={list.type} onItems={setItems} />
            <div className="border-t border-line p-3">
              <button type="button" disabled={pending || !items?.length} className={primary}
                onClick={() => act(() => addToList(list.id, items ?? []), "Added", { then: () => setText("") })}>Add {items?.length ?? ""}</button>
            </div>
          </div>
        )}
        <div className="mt-3">{tools}</div>
        {filter === "all" && list.things > 1 && (
          <button type="button" disabled={pending} className="mt-2 min-h-10 text-[15px] text-mut underline"
            onClick={() => (list.ranked ? act(() => moveOnList(list.id, list.rows[0].id, null), "The order is gone")
              : act(() => moveOnList(list.id, list.rows[0].id, 1), "Numbered. Change a number to move a thing"))}>
            {list.ranked ? "Take the ranking away" : "Make this a ranked list"}
          </button>
        )}
      </div>
      <ul>
        {list.rows.map((r) => (
          <li key={r.id} className="flex min-h-14 items-center gap-3 border-t border-line pl-4 pr-2">
            {ordered && (
              <input key={r.rank ?? "none"} type="number" min={1} max={list.things} defaultValue={r.rank ?? ""} aria-label={`Place of ${r.name}`} disabled={pending}
                onBlur={(e) => {
                  const to = Number(e.target.value);
                  if (to !== r.rank && Number.isInteger(to) && to >= 1) act(() => moveOnList(list.id, r.id, Math.min(to, list.things)), `${r.name} moved`);
                }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                className="min-h-10 w-16 rounded-tile border border-cl bg-card px-2 text-right text-base tabular-nums" />
            )}
            <Link href={`/admin/things/${r.id}`} className="min-w-0 flex-1 py-3 font-medium hover:underline">{r.name}</Link>
            {r.type !== list.type && <span className="text-sm text-mut">{category(r.type).label}</span>}
            {r.draft && <Pill tone="violet">New</Pill>}
            {filter === "off" ? (
              <button type="button" disabled={pending} aria-label={`Put ${r.name} back`} className="inline-flex size-11 items-center justify-center rounded-tile text-mut hover:bg-segb"
                onClick={() => act(() => addToList(list.id, [{ id: r.id }]), `${r.name} is back`)}><ArrowCounterClockwise size={20} /></button>
            ) : (
              <button type="button" disabled={pending} aria-label={`Take ${r.name} off this list`} className="inline-flex size-11 items-center justify-center rounded-tile text-mut hover:bg-segb"
                onClick={() => act(() => removeFromList(list.id, r.id), `${r.name} is off this list`)}><X size={20} /></button>
            )}
          </li>
        ))}
        {!list.rows.length && <li className="border-t border-line px-4 py-8 text-center text-mut">{offset || list.things ? "Nothing here." : "Still empty. Add the first names above."}</li>}
      </ul>
    </Card>
  );
}

const ORDERS: [string, string][] = [["rank", "Ranking"], ["newest", "Newest first"], ["oldest", "Oldest first"], ["logged", "Last logged"], ["az", "A to Z"]];

const PARTS: [string, string][] = [["continent", "Continents"], ["country", "Countries"], ["city", "Cities"]];

export function ListDetails({ list, categories, headings, orgs, themes, ownThemes }: {
  list: AdminList; categories: Option[]; headings: Option[]; orgs: { id: string; name: string }[]; themes: Option[]; ownThemes: string[] | null;
}) {
  const { act, pending } = useAct();
  const [v, setV] = useState({
    name: list.name, description: list.description ?? "", words: list.words ?? "", default_order: list.default_order ?? "", tick_word: list.tick_word ?? "", category: list.type ?? "", under: list.under ?? "", yours_first: list.yours_first, picked: list.picked,
    maker_org_id: list.maker_org_id ?? "", based_on_org_id: list.based_on_org_id ?? "",
    based_on_note: list.based_on_note ?? "", based_on_url: list.based_on_url ?? "", follow_mode: list.follow_mode ?? "", show_total: list.show_total === null ? "" : String(list.show_total), famous: list.famous, yearly: list.yearly, quiet: list.quiet, said_as: list.said_as ?? "", short_name: list.short_name ?? "",
  });
  const [kinds, setKinds] = useState(list.follow_parts ?? PARTS.map(([k]) => k));
  // World Heritage shares its category with the lists of its parts, so it stays.
  const fixed = list.type === "whs";
  const [place, setPlace] = useState<Place>({ part_of: list.part_of_id, bigger: list.bigger });
  const [picked, setPicked] = useState<string[] | null>(ownThemes);
  const [org, setOrg] = useState({ name: "", website: "" });
  const [note, setNote] = useState("");
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const id = (s: string) => (s ? Number(s) : null);
  const fields: Fields = {
    name: v.name.trim(), description: v.description.trim() || null, words: v.words.trim() || null, default_order: v.default_order || null, tick_word: v.tick_word || null,
    maker_org_id: id(v.maker_org_id), based_on_org_id: id(v.based_on_org_id),
    based_on_note: v.based_on_note.trim() || null, based_on_url: v.based_on_url.trim() || null,
    part_of_id: id(place.part_of ?? ""), bigger: place.part_of ? null : place.bigger?.trim() || null, famous: !!place.part_of && v.famous, said_as: v.said_as.trim() || null, short_name: v.short_name.trim() || null, quiet: v.quiet, under: v.under || null, yours_first: v.yours_first, picked: v.picked, yearly: v.yearly, follow_mode: v.follow_mode || null, show_total: v.show_total ? v.show_total === "true" : null, follow_parts: kinds.length % PARTS.length ? kinds : null,
    themes: picked?.length ? picked : null, ...(fixed || !v.category ? {} : { category: v.category }),
  };
  const orgOptions = orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>);
  return (
    <>
      <Card className="p-4">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act(() => saveList(list.id, fields), "Saved"); }}>
          <Field label="Name"><input required value={v.name} onChange={set("name")} maxLength={120} className={inputClass} /></Field>
          <Field label="One line about it"><textarea rows={2} value={v.description} onChange={set("description")} className={`${inputClass} py-2.5`} /></Field>
          <Field label="Also found by, with commas"><textarea rows={2} maxLength={300} value={v.words} onChange={set("words")} placeholder="Besides its name and category: oscars, academy awards" className={`${inputClass} py-2.5`} /></Field>
          {!fixed && (
            <Field label="What is on it">
              <select value={v.category} onChange={set("category")} className={inputClass}>{categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select>
            </Field>
          )}
          <Field label="Category">
            <select value={v.under} onChange={set("under")} className={inputClass}>
              <option value="">Follows from what is on it</option>
              {headings.map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}
            </select>
          </Field>
          {!!list.could_be_in?.length && (
            <div>
              <p className="mb-1.5 text-sm font-medium text-mut">Part of</p>
              <PlacePick place={place} lists={list.could_be_in} pick={setPlace} />
              {place.part_of && <label className="mt-1 flex min-h-11 items-center gap-2.5"><input type="checkbox" className="size-5 accent-[var(--acc)]" checked={v.famous} onChange={(e) => setV((o) => ({ ...o, famous: e.target.checked }))} />Always show in Explore</label>}
              {place.part_of && (
                <div className="mt-2 grid gap-4">
                  <Field label="Name on the page of that list"><input value={v.short_name} onChange={set("short_name")} maxLength={40} placeholder={v.name} className={inputClass} /></Field>
                  <Field label="What is on it says"><input value={v.said_as} onChange={set("said_as")} maxLength={30} placeholder="Nothing. For a series: Monument, WorldTour" className={inputClass} /></Field>
                </div>
              )}
            </div>
          )}
          <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className="size-5 accent-[var(--acc)]" checked={v.quiet} onChange={(e) => setV((o) => ({ ...o, quiet: e.target.checked }))} />Only a badge, not in Explore</label>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-mut">Theme</legend>
            <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className="size-5 accent-[var(--acc)]" checked={picked === null} onChange={(e) => setPicked(e.target.checked ? null : [])} />The same as its category</label>
            {picked !== null && <ThemePicks themes={themes} on={picked} set={setPicked} />}
          </fieldset>
          <Field label="Opens sorted by">
            <select value={v.default_order} onChange={set("default_order")} className={inputClass}>
              <option value="">The app chooses</option>
              {ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="A tick means">
            <select value={v.tick_word} onChange={set("tick_word")} className={inputClass}>
              <option value="">The word of its category: {countWord(v.category)}</option>
              {TICK_WORDS.map((w) => <option key={w} value={w}>{w[0].toUpperCase() + w.slice(1)}</option>)}
            </select>
          </Field>
          <div>
            <Field label="Total beside the count">
              <select value={v.show_total} onChange={set("show_total")} className={inputClass}>
                <option value="">The app chooses: a total up to {TOTAL_UP_TO} things</option>
                <option value="true">Always a total, &ldquo;9 of {list.things.toLocaleString("en")}&rdquo;</option>
                <option value="false">Only the number, &ldquo;9&rdquo;</option>
              </select>
            </Field>
            <p className="mt-1.5 text-sm text-mut">Only with a total can somebody finish it and get a badge. Its parts do the same. People can switch it for themselves under Following.</p>
          </div>
          <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className="size-5 accent-[var(--acc)]" checked={v.yours_first} onChange={(e) => setV((o) => ({ ...o, yours_first: e.target.checked }))} />A catalogue: opens on what you logged, the rest is found by searching</label>
          {!v.yours_first && <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className="size-5 accent-[var(--acc)]" checked={v.yearly} onChange={(e) => setV((o) => ({ ...o, yearly: e.target.checked }))} />New ones every year: a finished one says up to which year</label>}
          {!v.yours_first && <label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" className="size-5 accent-[var(--acc)]" checked={!v.picked} onChange={(e) => setV((o) => ({ ...o, picked: !e.target.checked }))} />Only facts: nobody chose what is on it, so it carries no mark</label>}
          <Field label="What people can follow">
            <select value={v.follow_mode} onChange={set("follow_mode")} className={inputClass}>
              <option value="">The app chooses, by how long it is</option>
              <option value="whole">Only the whole list</option>
              <option value="both">The whole list, or a part</option>
              <option value="part">Ask which part first</option>
            </select>
          </Field>
          {v.follow_mode !== "whole" && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-mut">Parts people can follow</legend>
              <div className="flex flex-wrap gap-x-5">
                {PARTS.map(([k, l]) => (
                  <label key={k} className="flex min-h-11 items-center gap-2.5">
                    <input type="checkbox" className="size-5 accent-[var(--acc)]" checked={kinds.includes(k)} disabled={kinds.length === 1 && kinds.includes(k)}
                      onChange={(e) => setKinds(PARTS.map(([x]) => x).filter((x) => (x === k ? e.target.checked : kinds.includes(x))))} />{l}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Field label="By">
            <select value={v.maker_org_id} onChange={set("maker_org_id")} className={inputClass}><option value="">{list.owner ?? APP_NAME}</option>{orgOptions}</select>
          </Field>
          <Field label="Follows a list of">
            <select value={v.based_on_org_id} onChange={set("based_on_org_id")} className={inputClass}><option value="">Nobody</option>{orgOptions}</select>
          </Field>
          {(v.based_on_org_id || v.based_on_note || v.based_on_url) && (
            <>
              <Field label="Which list, and from when"><input value={v.based_on_note} onChange={set("based_on_note")} className={inputClass} /></Field>
              <Field label="Link to it"><input type="url" value={v.based_on_url} onChange={set("based_on_url")} placeholder="https://" className={inputClass} /></Field>
            </>
          )}
          <button type="submit" disabled={pending} className={primary}>Save</button>
        </form>
        {list.credit && <p className="mt-4 text-sm text-mut">Credit: {list.credit}</p>}
        {list.imported && <p className="mt-2 text-sm text-mut">Loaded by an import. What you change here stays when it loads again.</p>}
      </Card>
      <Card className="p-4">
        <details>
          <summary className="min-h-8 cursor-pointer font-medium">Organisation</summary>
          <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); act(() => saveOrganisation(org.name, org.website), "Added. Pick it above", { noUndo: true, then: () => setOrg({ name: "", website: "" }) }); }}>
            <Field label="Add an organisation"><input required value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} className={inputClass} /></Field>
            <Field label="Website"><input type="url" value={org.website} onChange={(e) => setOrg({ ...org, website: e.target.value })} placeholder="https://" className={inputClass} /></Field>
            <button type="submit" disabled={pending} className={secondary}>Add</button>
          </form>
          {(list.maker_org_id || list.based_on_org_id) && (list.org_approved_at ? (
            <button type="button" disabled={pending} className={`${secondary} mt-4 w-full`} onClick={() => act(() => setOrgApproval(list.id, false, ""), "Gold mark taken away")}>Take the gold mark away</button>
          ) : (
            <form className="mt-4 grid gap-3 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); act(() => setOrgApproval(list.id, true, note), "Gold mark given"); }}>
              <Field label="They approved this list: who, and how do you know?"><input required value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} /></Field>
              <button type="submit" disabled={pending} className={secondary}>Give the gold mark</button>
            </form>
          ))}
        </details>
      </Card>
    </>
  );
}
