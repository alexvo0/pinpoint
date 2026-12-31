"use client";

import Link from "next/link";
import { useState } from "react";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import type { AdminCategory, Option } from "@/lib/admin-types";
import { hasWords } from "@/lib/admin-lists";
import { NewCategory } from "@/components/admin/category-editor";
import { FilterPick } from "@/components/admin/filter-pick";
import { Card, inputClass, primary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";

const USE = [{ key: "category", name: "Categories" }, { key: "things", name: "Only kinds of things" }];
const n = (x: number, one: string, many: string) => `${x.toLocaleString("en")} ${x === 1 ? one : many}`;
const nameOf = (c: AdminCategory) => c.fields.heading ?? c.fields.name;

/** All categories and kinds, to find one by its name, its search words or its theme. */
export function CategoriesTable({ cats, themes }: { cats: AdminCategory[]; themes: Option[] }) {
  const [q, setQ] = useState(""), [theme, setTheme] = useState(""), [use, setUse] = useState(""), [adding, setAdding] = useState(false);
  const parent = (c: AdminCategory) => cats.find((x) => x.key === c.fields.shown_under);
  const themesOf = (c: AdminCategory) => (parent(c) ?? c).fields.themes;
  const usedAs = (c: AdminCategory) => (c.fields.used_for === "things" ? "things" : "category");
  const fits = (c: AdminCategory, skip?: "theme" | "use") => (skip === "theme" || !theme || themesOf(c).includes(theme)) && (skip === "use" || !use || usedAs(c) === use)
    && hasWords(`${c.fields.name} ${c.fields.plural ?? ""} ${c.fields.heading ?? ""} ${c.fields.words ?? ""}`, q);
  const sorted = [...cats].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  // One that shows under another stands right below it, also when only one of the two is found.
  const rows = sorted.filter((c) => !parent(c)).flatMap((c) => [c, ...sorted.filter((x) => parent(x) === c)]).filter((c) => fits(c));
  return (
    <>
      <div className="mb-5 flex items-center justify-between gap-3">
        <h1 className="font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Categories</h1>
        {!adding && <button type="button" onClick={() => setAdding(true)} className={primary}><Plus size={18} weight="bold" aria-hidden />New category</button>}
      </div>
      {adding && <NewCategory />}
      <label className="relative block">
        <span className="sr-only">Find a category</span>
        <MagnifyingGlass size={18} aria-hidden className="absolute left-3 top-3.5 text-mut" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a category" autoComplete="off" className={`${inputClass} pl-9`} />
      </label>
      <div className="mb-4 mt-3 flex flex-wrap items-center gap-2">
        <FilterPick label="Theme" value={theme} pick={setTheme} items={themes.map((t) => ({ ...t, n: cats.filter((c) => fits(c, "theme") && themesOf(c).includes(t.key)).length })).filter((t) => t.n || t.key === theme)} />
        <FilterPick label="Used for" value={use} pick={setUse} items={USE.map((u) => ({ ...u, n: cats.filter((c) => fits(c, "use") && usedAs(c) === u.key).length }))} />
        <span className="ml-auto text-sm text-mut">{rows.length === cats.length ? cats.length : `${rows.length} of ${cats.length}`}</span>
      </div>
      <Card className="overflow-hidden">
        <ul>
          {rows.map((c) => {
            const under = parent(c), at = themes.filter((t) => c.fields.themes.includes(t.key)).map((t) => t.name).join(", ");
            return (
              <li key={c.key} className="border-b border-line last:border-b-0">
                <Link href={`/admin/categories/${c.key}`} className={`flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-bg ${under && rows.includes(under) ? "pl-10" : ""}`}>
                  <CategoryTile categoryKey={c.key} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{nameOf(c)}{c.fields.heading && c.fields.heading !== c.fields.name && <span className="font-normal text-mut">, {c.fields.name.toLowerCase().replace("lego", "LEGO")}</span>}</span>
                    <span className="block text-sm text-mut">{under ? `Shown under ${nameOf(under)}` : c.fields.used_for === "things" ? "Only a kind of thing" : at || "In no theme"}</span>
                  </span>
                  <span className="shrink-0 text-right text-sm text-mut">{n(c.lists, "list", "lists")}{c.fields.used_for !== "lists" && <><br />{n(c.things, "thing", "things")}</>}</span>
                </Link>
              </li>
            );
          })}
          {!rows.length && <li className="px-4 py-10 text-center text-mut">Nothing found</li>}
        </ul>
      </Card>
    </>
  );
}
