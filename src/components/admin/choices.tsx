"use client";

import { useState } from "react";
import { X } from "@phosphor-icons/react";
import { addChoice, removeChoice } from "@/app/admin/actions";
import type { ThingChoices } from "@/lib/admin";
import type { ChoiceScope } from "@/lib/admin-types";
import { category } from "@/lib/categories";
import { useAct } from "@/components/admin/shell";
import { Card, Field, inputClass, secondary } from "@/components/admin/ui";

function ScopePick({ value, onChange, name, type, shared }: { value: ChoiceScope; onChange: (s: ChoiceScope) => void; name: string; type: string; shared: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as ChoiceScope)} className={inputClass}>
      <option value="thing">{shared ? `At ${name}, and in the search` : `At ${name}`}</option>
      {shared && <option value="search">Only in the search</option>}
      <option value="all">{`Everywhere in the category ${category(type).label}`}</option>
    </select>
  );
}

/** What people can pick at this thing when they log it, to add to or take off. */
export function ThingAnswers({ id, name, type, details }: { id: string; name: string; type: string; details: ThingChoices[] }) {
  if (!details.length) return null;
  return (
    <Card className="p-4">
      <h2 className="font-medium">Answers when logging</h2>
      {details.map((d) => <One key={d.field} id={id} name={name} type={type} d={d} />)}
    </Card>
  );
}

function One({ id, name, type, d }: { id: string; name: string; type: string; d: ThingChoices }) {
  const { act, pending } = useAct(), always = d.wide && !d.shared;
  const [text, setText] = useState(""), [city, setCity] = useState(""), [scope, setScope] = useState<ChoiceScope>("thing"), [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-line pt-3">
      <h3 className="text-sm font-medium text-mut">{d.label}</h3>
      {d.fixed.length > 0 && <p className="mt-1 text-[15px]">{d.fixed.map((c) => (c.city ? `${c.name} (${c.city})` : c.name)).join(", ")}</p>}
      {d.added.length > 0 && (
        <ul className="mt-1">
          {d.added.map((c) => (
            <li key={c.id} className="flex min-h-11 items-center gap-2">
              <span className="min-w-0 flex-1 break-words">{c.name}<span className="text-sm text-mut">{c.city && `, ${c.city}`}{c.everywhere && ", everywhere in this category"}</span></span>
              <button type="button" disabled={pending} aria-label={`Take ${c.name} off`} onClick={() => act(() => removeChoice(id, c.id), "Taken off")} className="inline-flex size-11 items-center justify-center text-mut"><X size={16} /></button>
            </li>
          ))}
        </ul>
      )}
      {!open ? <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-sm font-medium text-acc">Add one</button> : (
        <form className="mt-2 grid gap-3" onSubmit={(e) => { e.preventDefault(); act(() => addChoice(id, d.field, text, city, always ? "all" : scope, null), "Added", { then: () => { setText(""); setCity(""); setOpen(false); } }); }}>
          <Field label="Name"><input required maxLength={120} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} /></Field>
          {d.field === "venue" && <Field label="City"><input maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} /></Field>}
          {!always && <Field label="Where people can pick it"><ScopePick value={scope} onChange={setScope} name={name} type={type} shared={d.shared} /></Field>}
          <button type="submit" disabled={pending || !text.trim()} className={secondary}>Add</button>
        </form>
      )}
    </div>
  );
}
