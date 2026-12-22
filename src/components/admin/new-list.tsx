"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CaretLeft } from "@phosphor-icons/react";
import { newList } from "@/app/admin/actions";
import type { Item, Option } from "@/lib/admin-types";
import { NameMatch } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { Card, Field, inputClass, primary, secondary } from "@/components/admin/ui";

export function NewList({ categories }: { categories: Option[] }) {
  const router = useRouter();
  const { act, pending } = useAct();
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [text, setText] = useState("");
  const [items, setItems] = useState<Item[] | null>([]);
  const ready = name.trim() && type && (!text.trim() || items);
  return (
    <>
      <Link href="/admin/lists" className={secondary}><CaretLeft size={16} aria-hidden />Lists</Link>
      <h1 className="mb-5 mt-4 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">New list</h1>
      <div className="grid items-start gap-5 desk:grid-cols-2">
        <Card className="grid gap-4 p-4">
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={inputClass} /></Field>
          <Field label="What is on it">
            <select value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
              <option value="" disabled>Pick a category</option>
              {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Paste the names, one per line">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} className={`${inputClass} py-2.5 leading-relaxed`} />
          </Field>
        </Card>
        <Card className="overflow-hidden">
          {type ? <NameMatch text={text} type={type} onItems={setItems} />
            : <p className="px-4 py-8 text-center text-sm text-mut">Pick a category first. Names are looked up inside it.</p>}
          <div className="border-t border-line p-4">
            <button type="button" disabled={!ready || pending} className={`${primary} w-full`}
              onClick={() => act(async () => {
                const r = await newList(name, type, text.trim() ? items ?? [] : []);
                if (r.ok && r.edit) router.push(`/admin/lists/${r.edit}`);
                return r;
              }, "Draft made", { noUndo: true })}>
              Make a draft{items?.length && text.trim() ? ` with ${items.length}` : ""}
            </button>
            <p className="mt-2 text-sm text-mut">Only you see a draft, and the new things in it.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
