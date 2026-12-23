import Link from "next/link";
import { CategoryIcon } from "@/components/icon";
import { hueVars, listLook, type ListLook } from "@/lib/categories";
import type { PinnedFact } from "@/lib/list-facts";
import { pinned, type ProfileList } from "@/lib/profile";

const n = (v: number) => v.toLocaleString("en");

/** A finished list: a filled diamond in the category's colour. */
export function Badge({ categoryKey, look, size = 66 }: { categoryKey: string | null; look?: ListLook | null; size?: number }) {
  const v = hueVars(listLook(categoryKey, look).hue);
  return (
    <span aria-hidden className="inline-grid shrink-0 rotate-45 scale-[.8] place-items-center rounded-[33%] text-white"
      style={{
        width: size, height: size,
        background: `linear-gradient(135deg, color-mix(in srgb, ${v.mid} 55%, #fff), ${v.mid} 48%, color-mix(in srgb, ${v.mid} 62%, #20244a))`,
        boxShadow: `inset 0 0 0 3px rgba(255,255,255,.5), 0 8px 18px color-mix(in srgb, ${v.mid} 40%, transparent)`,
      }}>
      <span className="-rotate-45"><CategoryIcon name={listLook(categoryKey, look).icon} size={Math.round(size * 0.45)} weight="fill" /></span>
    </span>
  );
}

/** A list on its way: the category icon in a ring that fades in towards a dot at where you are. */
function PinRing({ list, size = 68 }: { list: ProfileList; size?: number }) {
  const v = hueVars(listLook(list.categoryKey, list.look).hue);
  const p = list.total && list.done ? Math.max(0.03, Math.min(list.done / list.total, 1)) : 0;
  const a = p * 2 * Math.PI, r = size / 2 - 4.5, dot = 10;
  return (
    <span aria-hidden className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size, color: v.deep }}>
      <span className="absolute inset-[2px] rounded-full" style={{
        background: `conic-gradient(color-mix(in srgb, ${v.mid} 35%, var(--rg)), ${v.mid} ${p * 100}%, var(--rg) 0)`,
        mask: "radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4.5px))",
        WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4.5px))",
      }} />
      {p > 0 && <span className="absolute rounded-full border-2 border-card" style={{
        width: dot, height: dot, background: v.mid,
        left: size / 2 + r * Math.sin(a) - dot / 2, top: size / 2 - r * Math.cos(a) - dot / 2,
      }} />}
      <CategoryIcon name={listLook(list.categoryKey, list.look).icon} size={30} />
    </span>
  );
}

function Pin({ list, done }: { list: ProfileList; done?: boolean }) {
  return (
    <li className="w-[84px] shrink-0 desk:w-[88px]">
      <Link href={`/l/${list.slug}`} className="flex flex-col items-center rounded-tile text-center text-[13px] leading-tight focus-visible:-outline-offset-2">
        <span className="grid h-[72px] place-items-center">{done ? <Badge categoryKey={list.categoryKey} look={list.look} /> : <PinRing list={list} />}</span>
        <span className="mt-1.5 line-clamp-2 max-w-full font-medium break-words">{list.name}</span>
        <span className="mt-0.5 text-mut">
          {done ? `All ${n(list.total)}` : list.total ? `${n(list.done)} of ${n(list.total)}` : `${n(list.done)} so far`}
        </span>
      </Link>
    </li>
  );
}

/** A pinned fact: its number in a round of the category's colour, the unit small below it ("15,320" and "km"). */
function FactPin({ fact: f }: { fact: PinnedFact }) {
  const v = hueVars(listLook(f.list.categoryKey, f.list.look).hue);
  const [, value, unit] = /^(.*\d) (km|m)$/.exec(f.value) ?? [null, f.value, null];
  return (
    <li className="w-[84px] shrink-0 desk:w-[88px]">
      <Link href={`/l/${f.list.slug}`} className="flex flex-col items-center rounded-tile text-center text-[13px] leading-tight focus-visible:-outline-offset-2">
        <span className="grid h-[72px] place-items-center">
          <span className="grid size-[68px] place-content-center rounded-full" style={{ background: v.tint, color: v.deep }}>
            <span className={`font-display font-semibold leading-none tracking-[-0.04em] ${value.length > 5 ? "text-base" : value.length > 3 ? "text-lg" : "text-[26px]"}`}>{value}</span>
            {unit && <span className="mt-0.5 text-xs leading-none">{unit}</span>}
          </span>
        </span>
        <span className="mt-1.5 line-clamp-2 max-w-full font-medium break-words first-letter:uppercase">{f.label}</span>
        <span className="mt-0.5 line-clamp-2 max-w-full text-mut break-words">{f.list.name}</span>
      </Link>
    </li>
  );
}

/** One row (Alex, 22 Dec): badges of finished lists, a line, then the pinned lists on their way, then pinned facts. */
export function PinRow({ lists, facts }: { lists: ProfileList[]; facts: PinnedFact[] }) {
  const { badges, rings } = pinned(lists);
  return (
    <ul aria-label="Pinned" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:ml-auto desk:w-max desk:max-w-full desk:gap-0.5 desk:px-0 desk:pt-1">
      {badges.map((l) => <Pin key={l.id} list={l} done />)}
      {badges.length > 0 && rings.length + facts.length > 0 && <li role="presentation" className="mx-1.5 w-px shrink-0 bg-cl" />}
      {rings.map((l) => <Pin key={l.id} list={l} />)}
      {facts.map((f) => <FactPin key={`${f.list.id}-${f.key}`} fact={f} />)}
    </ul>
  );
}
