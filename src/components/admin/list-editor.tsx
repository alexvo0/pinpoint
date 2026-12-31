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
import { Name, Small } from "@/components/admin/draft-parts";
import { SETTING } from "@/lib/admin-lists";
import { SaveBar } from "@/components/admin/save-bar";
import { Switch } from "@/components/switch";
import { Card, check, Field, inputClass, ListState, Pill, primary, secondary } from "@/components/admin/ui";

export function ListHead({ list }: { list: AdminList }) {
  const { act, pending } = useAct();
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const mine = !list.owner;
  return (
    <>
      <Link href="/admin/lists" className={secondary} onClick={(e) => {
        // Back to the lists as they were filtered.
        let was: string | null = null;
        try { was = sessionStorage.getItem("admin-lists"); } catch {}
        if (was && !e.metaKey && !e.ctrlKey) { e.preventDefault(); router.push(`/admin/lists${was}`); }
      }}><CaretLeft size={16} aria-hidden />Lists</Link>
      <div className="mb-5 mt-4 flex flex-wrap items-center gap-3">
        <CategoryTile categoryKey={list.under ?? list.type} look={list} size={52} />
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

const same = (a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" ? a.trim() === b.trim() : JSON.stringify(a) === JSON.stringify(b);

/** Everything about a list, in groups. Nothing is saved until Save, which floats at the bottom. */
export function ListDetails({ list, categories, headings, orgs, themes, ownThemes, checks }: {
  list: AdminList; categories: Option[]; headings: Option[]; orgs: { id: string; name: string }[]; themes: Option[]; ownThemes: string[] | null; /** What may be wrong with the things on it. */ checks: React.ReactNode;
}) {
  const { act, pending } = useAct();
  const start = {
    name: list.name, description: list.description ?? "", words: list.words ?? "", default_order: list.default_order ?? "", tick_word: list.tick_word ?? "", category: list.type ?? "", under: list.under ?? "", yours_first: list.yours_first, picked: list.picked,
    maker_org_id: list.maker_org_id ?? "", based_on_org_id: list.based_on_org_id ?? "", based_on_note: list.based_on_note ?? "", based_on_url: list.based_on_url ?? "",
    follow_mode: list.follow_mode ?? "", follow_parts: list.follow_parts ?? PARTS.map(([k]) => k), show_total: list.show_total === null ? "" : String(list.show_total), yearly: list.yearly, said_as: list.said_as ?? "", short_name: list.short_name ?? "",
    shown: (list.quiet ? "badge" : list.famous ? "always" : "") as "" | "always" | "badge", place: { part_of: list.part_of_id, bigger: list.bigger } as Place, themes: ownThemes,
  };
  type V = typeof start;
  const [v, setV] = useState(start);
  const put = <K extends keyof V>(k: K, x: V[K]) => setV((o) => ({ ...o, [k]: x }));
  const set = (k: keyof V) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const [org, setOrg] = useState({ name: "", website: "" }), [note, setNote] = useState("");
  // World Heritage shares its category with the lists of its parts, so it stays.
  const fixed = list.type === "whs", part = list.could_be_in?.find((l) => l.id === v.place.part_of);
  const id = (s: string) => (s ? Number(s) : null);
  const changed = (Object.keys(start) as (keyof V)[]).filter((k) => !same(v[k], start[k]));
  const fields: Fields = {
    name: v.name.trim(), description: v.description.trim() || null, words: v.words.trim() || null, default_order: v.default_order || null, tick_word: v.tick_word || null,
    maker_org_id: id(v.maker_org_id), based_on_org_id: id(v.based_on_org_id), based_on_note: v.based_on_note.trim() || null, based_on_url: v.based_on_url.trim() || null,
    part_of_id: id(v.place.part_of ?? ""), bigger: v.place.part_of ? null : v.place.bigger?.trim() || null, famous: !!v.place.part_of && v.shown === "always", quiet: v.shown === "badge",
    said_as: v.said_as.trim() || null, short_name: v.short_name.trim() || null, under: v.under || null, yours_first: v.yours_first, picked: v.picked, yearly: v.yearly, follow_mode: v.follow_mode || null,
    show_total: v.show_total ? v.show_total === "true" : null, follow_parts: v.follow_parts.length % PARTS.length ? v.follow_parts : null, themes: v.themes?.length ? v.themes : null, ...(fixed || !v.category ? {} : { category: v.category }),
  };
  const orgOptions = orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>);
  const pick = (k: keyof V, name: string, options: React.ReactNode, small?: React.ReactNode) => (
    <Setting name={name} small={small}><select aria-label={name} value={String(v[k])} onChange={set(k)} className={inputClass}>{options}</select></Setting>
  );
  const turn = (name: string, small: string, on: boolean, go: (on: boolean) => void) => (
    <button type="button" role="switch" aria-checked={on} onClick={() => go(!on)} className="flex min-h-16 w-full items-center justify-between gap-4 border-b border-line px-4 py-2.5 text-left last:border-b-0"><span className="min-w-0"><Name>{name}</Name><Small>{small}</Small></span><Switch on={on} /></button>
  );
  return (
    <>
      <form id="list" className="pb-24 desk:pb-0" onSubmit={(e) => { e.preventDefault(); act(() => saveList(list.id, fields), "Saved"); }}>
        <div className={typeof location !== "undefined" && location.search.includes("set=b") ? "max-w-[820px]" : typeof location !== "undefined" && location.search.includes("set=c") ? "grid grid-cols-[220px_minmax(0,1fr)] gap-6 max-desk:grid-cols-1" : "grid items-start gap-x-6 desk:grid-cols-2"}>
          {typeof location !== "undefined" && location.search.includes("set=c") && <nav className="flex gap-1 overflow-x-auto desk:flex-col">{["Name and search", "Where it stands", "On the page", "Following", "Who made it"].map((t) => <span key={t} className={`flex min-h-11 shrink-0 items-center rounded-tile px-3.5 font-medium ${t === "Where it stands" ? "bg-segb" : "text-mut"}`}>{t}</span>)}</nav>}
          <div className="min-w-0">
            <Group title="Name and search" first>
              <Setting name="Name"><input required aria-label="Name" value={v.name} onChange={set("name")} maxLength={120} className={inputClass} /></Setting>
              <Setting name="One line about it" tall><textarea aria-label="One line about it" rows={2} value={v.description} onChange={set("description")} className={`${inputClass} py-2.5`} /></Setting>
              <Setting name="Also found by" small="With commas" tall><textarea aria-label="Also found by" rows={2} maxLength={300} value={v.words} onChange={set("words")} placeholder="oscars, academy awards" className={`${inputClass} py-2.5`} /></Setting>
            </Group>
            <Group title="Where it stands">
              {!fixed && pick("category", "What is on it", categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>))}
              {pick("under", "Category", <><option value="">Follows from what is on it</option>{headings.map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}</>)}
              <Setting name="Themes" tall={v.themes !== null}>
                <div>
                  <select aria-label="Themes" value={v.themes === null ? "" : "own"} onChange={(e) => put("themes", e.target.value ? ownThemes ?? [] : null)} className={inputClass}><option value="">The same as its category</option><option value="own">{v.themes?.length ? themes.filter((t) => v.themes?.includes(t.key)).map((t) => t.name).join(", ") : "Choose others"}</option></select>
                  {v.themes !== null && <ThemePicks themes={themes} on={v.themes} set={(t) => put("themes", t)} />}
                </div>
              </Setting>
              {!!list.could_be_in?.length && <Setting name="Part of"><PlacePick place={v.place} lists={list.could_be_in} pick={(p) => put("place", p)} /></Setting>}
              {pick("shown", "In Explore", <><option value="">{part ? `Only on ${part.name}` : "With its theme"}</option>{(part || v.shown === "always") && <option value="always">Always, under Well known</option>}<option value="badge">Only a badge, not in Explore</option></>)}
              {v.place.part_of && <>
                <Setting name="Short name" small={`On the page of ${part?.name ?? "that list"}`}><input aria-label="Short name" value={v.short_name} onChange={set("short_name")} maxLength={40} placeholder={v.name} className={inputClass} /></Setting>
                <Setting name="What is on it says" small="For a series: Monument, WorldTour"><input aria-label="What is on it says" value={v.said_as} onChange={set("said_as")} maxLength={30} placeholder="Nothing" className={inputClass} /></Setting>
              </>}
            </Group>
          </div>
          <div className="min-w-0">
            <Group title="On the page" first="desk">
              {pick("default_order", "Opens sorted by", <><option value="">The app chooses</option>{ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</>)}
              {pick("tick_word", "A tick means", <><option value="">As its category: {countWord(v.category)}</option>{TICK_WORDS.map((w) => <option key={w} value={w}>{w[0].toUpperCase() + w.slice(1)}</option>)}</>)}
              {pick("show_total", "Total beside the count", <><option value="">The app chooses, up to {TOTAL_UP_TO}</option><option value="true">Always, &ldquo;9 of {list.things.toLocaleString("en")}&rdquo;</option><option value="false">Only the number, &ldquo;9&rdquo;</option></>, "Needed to finish it")}
              {turn("Catalogue", "Opens on what you logged", v.yours_first, (on) => put("yours_first", on))}
              {!v.yours_first && turn("New ones every year", "A finished one says up to which year", v.yearly, (on) => put("yearly", on))}
              {!v.yours_first && turn("Only facts", "Nobody chose what is on it, so no mark", !v.picked, (on) => put("picked", !on))}
            </Group>
            <Group title="Following">
              {pick("follow_mode", "What people can follow", <><option value="">The app chooses, by length</option><option value="whole">Only the whole list</option><option value="both">The whole list, or a part</option><option value="part">Ask which part first</option></>)}
              {v.follow_mode !== "whole" && <Setting name="Parts">
                <span className="flex flex-wrap gap-x-4">{PARTS.map(([k, l]) => (
                  <label key={k} className="flex min-h-11 items-center gap-2"><input type="checkbox" className={check} checked={v.follow_parts.includes(k)} disabled={v.follow_parts.length === 1 && v.follow_parts.includes(k)}
                    onChange={(e) => put("follow_parts", PARTS.map(([x]) => x).filter((x) => (x === k ? e.target.checked : v.follow_parts.includes(x))))} />{l}</label>
                ))}</span></Setting>}
            </Group>
            <Group title="Who made it">
              {pick("maker_org_id", "By", <><option value="">{list.owner ?? APP_NAME}</option>{orgOptions}</>)}
              {pick("based_on_org_id", "Follows a list of", <><option value="">Nobody</option>{orgOptions}</>)}
              {(v.based_on_org_id || v.based_on_note || v.based_on_url) && <>
                <Setting name="Which list" small="And from when"><input aria-label="Which list, and from when" value={v.based_on_note} onChange={set("based_on_note")} className={inputClass} /></Setting>
                <Setting name="Link to it"><input aria-label="Link to it" type="url" value={v.based_on_url} onChange={set("based_on_url")} placeholder="https://" className={inputClass} /></Setting>
              </>}
            </Group>
          </div>
        </div>
      </form>
      <div className="mt-7 grid items-start gap-5 desk:grid-cols-2 desk:gap-6">
        <Card className="p-4">
          <details>
            <summary className="min-h-8 cursor-pointer font-medium">Another organisation, or the gold mark</summary>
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
          {list.credit && <p className="mt-3 text-sm text-mut">Credit: {list.credit}</p>}
          {list.imported && <p className="mt-2 text-sm text-mut">Loaded by an import. What you change here stays when it loads again.</p>}
        </Card>
        {checks}
      </div>
      <SaveBar form="list" changes={changed.map((k) => SETTING[k] ?? k)} back={() => setV(start)} />
    </>
  );
}

function Group({ title, first, children }: { title: string; /** Nothing above it, or only on a computer. */ first?: boolean | "desk"; children: React.ReactNode }) {
  const lab = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("set");
  const SUM: Record<string, string> = { "Name and search": "NHL arenas", "Where it stands": "Sports, Ice hockey", "On the page": "Sorted by the app, 32 with a total", Following: "Whole list", "Who made it": "Pinpoint" };
  if (lab === "b") return <details open={title === "Where it stands"} className="mb-2.5 overflow-hidden rounded-card bg-card"><summary className="flex min-h-16 cursor-pointer items-center justify-between gap-3 px-4"><span className="font-semibold">{title}</span><span className="text-sm text-mut">{SUM[title]}</span></summary><div className="border-t border-line">{children}</div></details>;
  if (lab === "c") return title === "Where it stands" ? <section><h2 className="mb-2.5 heading">{title}</h2><Card className="overflow-hidden">{children}</Card></section> : null;
  return <section className={first === true ? "" : first ? "mt-7 desk:mt-0" : "mt-7"}><h2 className="mb-2.5 heading">{title}</h2><Card className="overflow-hidden">{children}</Card></section>;
}
/** One setting: its name on the left, what it is on the right. */
function Setting({ name, small, tall, children }: { name: string; small?: React.ReactNode; tall?: boolean; children: React.ReactNode }) {
  return (
    <div className={`grid gap-x-4 gap-y-1.5 border-b border-line px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] ${tall ? "" : "sm:items-center"}`}>
      <div className={`min-w-0 ${tall ? "sm:pt-2.5" : ""}`}><Name>{name}</Name>{small && <Small>{small}</Small>}</div>{children}
    </div>
  );
}
