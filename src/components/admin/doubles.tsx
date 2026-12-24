"use client";

import Link from "next/link";
import { keepApart, mergeThings } from "@/app/admin/actions";
import type { Double } from "@/lib/admin-types";
import { useAct } from "@/components/admin/shell";
import { Card, secondary } from "@/components/admin/ui";

export function Doubles({ doubles, noPlace, listId }: { doubles: Double[]; noPlace: number; listId: string }) {
  const { act, pending } = useAct();
  return (
    <Card className="p-4">
      <h2 className="mb-1 text-sm font-medium text-mut">Checks</h2>
      {noPlace > 0 && <Link href={`/admin/lists/${listId}?f=no_place`} className="flex min-h-11 items-center underline">{noPlace} without a place on the map</Link>}
      {doubles.length > 0 && <p className="py-2">{doubles.length} maybe on here twice: same name, close together.</p>}
      <ul>
        {doubles.map((d) => (
          <li key={`${d.a}-${d.b}`} className="border-t border-line py-3">
            <p className="font-medium">{d.name}</p>
            <p className="text-sm text-mut">{d.km} km apart. <Link className="underline" href={`/admin/things/${d.a}`}>First</Link>, <Link className="underline" href={`/admin/things/${d.b}`}>second</Link></p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={pending} className={secondary} onClick={() => act(() => mergeThings(d.b, d.a), `${d.name} is one thing now`)}>Merge into the first</button>
              <button type="button" disabled={pending} className={secondary} onClick={() => act(() => keepApart(d.a, d.b), `Both stay: ${d.name}`)}>Keep both</button>
            </div>
          </li>
        ))}
      </ul>
      {!noPlace && !doubles.length && <p className="py-2">Nothing to fix.</p>}
    </Card>
  );
}
